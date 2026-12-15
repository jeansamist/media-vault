//! Encrypted files that can be read from any offset, so video can seek without decrypting
//! everything before the playhead.
//!
//! VLT1 files use 64 KiB chunks; VLT2 files use 1 MiB chunks. Both layouts start with a
//! 16-byte random nonce prefix, then independently sealed XChaCha20-Poly1305 chunks. A chunk's
//! nonce is the prefix plus its index, and its associated data is the plaintext length.
//!
//! Because chunks are independent, sealing and reading spread them across every core.

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use chacha20poly1305::aead::{AeadInPlace, KeyInit};
use chacha20poly1305::{Tag, XChaCha20Poly1305, XNonce};
use rand_core::{OsRng, RngCore};

use crate::services::crypto::FileKey;

const MAGIC_V1: &[u8; 4] = b"VLT1";
const MAGIC_V2: &[u8; 4] = b"VLT2";
const MAGIC: &[u8; 4] = MAGIC_V2;
const HEADER: u64 = 4 + 16;
const LEGACY_CHUNK: u64 = 64 * 1024;
pub const CHUNK: u64 = 1024 * 1024;
const TAG: u64 = 16;

/// What sealing a file produced.
#[derive(Debug, Clone)]
pub struct Sealed {
    /// The plaintext size.
    pub size: u64,
    /// The plaintext's hash from the hasher given to `seal_and_hash`.
    pub digest: String,
}

/// Encrypts `source` into `destination` and returns the plaintext size.
pub async fn seal(source: &Path, destination: &Path, key: &FileKey) -> laravel::Result<u64> {
    Ok(
        seal_and_hash(source, destination, key, blake3::Hasher::new(), Arc::default())
            .await?
            .size,
    )
}

/// Encrypts `source` into `destination` in one pass that also hashes the plaintext (into
/// `hasher`, which may be keyed) and counts sealed bytes into `progress`.
pub async fn seal_and_hash(
    source: &Path,
    destination: &Path,
    key: &FileKey,
    hasher: blake3::Hasher,
    progress: Arc<AtomicU64>,
) -> laravel::Result<Sealed> {
    let (source, destination, key) = (source.to_owned(), destination.to_owned(), key.clone());

    laravel::task::spawn_blocking(move || seal_blocking(&source, &destination, &key, hasher, &progress)).await?
}

/// Encrypts a small value, like a thumbnail, into one sealed file.
pub async fn seal_bytes(bytes: &[u8], destination: &Path, key: &FileKey) -> laravel::Result<()> {
    let sealed = seal_slice(bytes, key)?;
    tokio::fs::write(destination, sealed).await?;
    Ok(())
}

/// Decrypts a whole sealed file into memory; meant for thumbnails, not videos.
pub async fn open_bytes(path: &Path, key: &FileKey) -> laravel::Result<Vec<u8>> {
    let (path, key) = (path.to_owned(), key.clone());

    laravel::task::spawn_blocking(move || {
        let reader = Reader::open_blocking(&path, &key)?;
        let mut plain = Vec::with_capacity(reader.len() as usize);
        for piece in reader.decrypt_range(0, reader.len().saturating_sub(1))? {
            plain.extend_from_slice(&piece);
        }
        Ok(plain)
    })
    .await?
}

fn workers() -> usize {
    std::thread::available_parallelism().map_or(4, usize::from).clamp(1, 16)
}

fn seal_blocking(
    source: &Path,
    destination: &Path,
    key: &FileKey,
    mut hasher: blake3::Hasher,
    progress: &AtomicU64,
) -> laravel::Result<Sealed> {
    let mut input = File::open(source)?;
    let total = input.metadata()?.len();
    let mut output = std::io::BufWriter::with_capacity(8 * CHUNK as usize, File::create(destination)?);

    let prefix = random_prefix();
    output.write_all(MAGIC)?;
    output.write_all(&prefix)?;

    let cipher = XChaCha20Poly1305::new((&**key).into());
    let threads = workers();
    let batch_chunks = threads * 2;
    let mut plain = vec![0u8; batch_chunks * CHUNK as usize];
    let mut sealed = vec![0u8; plain.len()];
    let mut tags = vec![Tag::default(); batch_chunks];
    let mut first_index = 0u64;
    let mut done = 0u64;

    while done < total {
        let length = (total - done).min(plain.len() as u64) as usize;
        input.read_exact(&mut plain[..length])?;
        let (batch, out) = (&plain[..length], &mut sealed[..length]);

        // One thread hashes the plaintext while the others encrypt copies of it.
        hasher = std::thread::scope(|scope| -> laravel::Result<blake3::Hasher> {
            let hashing = scope.spawn(move || {
                hasher.update(batch);
                hasher
            });
            let per_thread = batch_chunks.div_ceil(threads);
            let groups = batch
                .chunks(per_thread * CHUNK as usize)
                .zip(out.chunks_mut(per_thread * CHUNK as usize))
                .zip(tags.chunks_mut(per_thread))
                .enumerate();
            let mut handles = Vec::with_capacity(threads);
            for (group, ((from, to), tag_group)) in groups {
                let (cipher, prefix) = (&cipher, &prefix);
                let first = first_index + (group * per_thread) as u64;
                handles.push(scope.spawn(move || -> laravel::Result<()> {
                    let pieces = from.chunks(CHUNK as usize).zip(to.chunks_mut(CHUNK as usize));
                    for (offset, ((from, to), tag)) in pieces.zip(tag_group.iter_mut()).enumerate() {
                        to.copy_from_slice(from);
                        *tag = cipher
                            .encrypt_in_place_detached(&nonce(prefix, first + offset as u64), &total.to_be_bytes(), to)
                            .map_err(|_| laravel::Error::msg("Couldn't encrypt the file."))?;
                    }
                    Ok(())
                }));
            }
            for handle in handles {
                handle
                    .join()
                    .map_err(|_| laravel::Error::msg("An encryption thread crashed."))??;
            }
            hashing
                .join()
                .map_err(|_| laravel::Error::msg("The hashing thread crashed."))
        })?;

        for (chunk, tag) in sealed[..length].chunks(CHUNK as usize).zip(&tags) {
            output.write_all(chunk)?;
            output.write_all(tag)?;
        }
        first_index += length.div_ceil(CHUNK as usize) as u64;
        done += length as u64;
        progress.store(done, Ordering::Relaxed);
    }

    output.flush()?;
    Ok(Sealed {
        size: total,
        digest: hasher.finalize().to_hex().to_string(),
    })
}

fn seal_slice(bytes: &[u8], key: &FileKey) -> laravel::Result<Vec<u8>> {
    let prefix = random_prefix();
    let cipher = XChaCha20Poly1305::new((&**key).into());
    let total = bytes.len() as u64;
    let mut sealed =
        Vec::with_capacity(bytes.len() + HEADER as usize + TAG as usize * (bytes.len() / CHUNK as usize + 1));
    sealed.extend_from_slice(MAGIC);
    sealed.extend_from_slice(&prefix);

    for (index, chunk) in bytes.chunks(CHUNK as usize).enumerate() {
        let start = sealed.len();
        sealed.extend_from_slice(chunk);
        let tag = cipher
            .encrypt_in_place_detached(
                &nonce(&prefix, index as u64),
                &total.to_be_bytes(),
                &mut sealed[start..],
            )
            .map_err(|_| laravel::Error::msg("Couldn't encrypt the file."))?;
        sealed.extend_from_slice(&tag);
    }

    Ok(sealed)
}

/// Random access to a sealed file's plaintext. Reads use positional I/O, so one reader can
/// decrypt several chunks at once.
pub struct Reader {
    file: File,
    cipher: XChaCha20Poly1305,
    prefix: [u8; 16],
    len: u64,
    chunk_size: u64,
}

impl Reader {
    pub async fn open(path: &Path, key: &FileKey) -> laravel::Result<Self> {
        let (path, key) = (path.to_owned(), key.clone());
        laravel::task::spawn_blocking(move || Self::open_blocking(&path, &key)).await?
    }

    pub fn open_blocking(path: &Path, key: &FileKey) -> laravel::Result<Self> {
        let mut file = File::open(path)?;
        let sealed_len = file.metadata()?.len();

        let mut header = [0u8; HEADER as usize];
        file.read_exact(&mut header)?;
        let chunk_size = if &header[..4] == MAGIC_V1.as_slice() {
            LEGACY_CHUNK
        } else if &header[..4] == MAGIC_V2.as_slice() {
            CHUNK
        } else {
            return Err(laravel::Error::msg("This isn't a vault file."));
        };

        Ok(Self {
            file,
            cipher: XChaCha20Poly1305::new((&**key).into()),
            prefix: header[4..].try_into().expect("16 bytes"),
            len: plain_len_for(sealed_len, chunk_size),
            chunk_size,
        })
    }

    /// The plaintext size.
    pub fn len(&self) -> u64 {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn chunk_size(&self) -> u64 {
        self.chunk_size
    }

    /// Decrypts chunk `index` and returns its plaintext.
    pub fn chunk(&self, index: u64) -> laravel::Result<Vec<u8>> {
        let start = index * self.chunk_size;
        if start >= self.len {
            return Err(laravel::Error::msg("Read past the end of the file."));
        }
        let length = (self.len - start).min(self.chunk_size) as usize;
        let mut sealed = vec![0u8; length + TAG as usize];
        read_exact_at(&self.file, &mut sealed, HEADER + index * (self.chunk_size + TAG))?;

        let (body, tag) = sealed.split_at_mut(length);
        let tag = Tag::clone_from_slice(tag);
        self.cipher
            .decrypt_in_place_detached(&nonce(&self.prefix, index), &self.len.to_be_bytes(), body, &tag)
            .map_err(|_| laravel::Error::msg("This file was modified or is corrupt."))?;
        sealed.truncate(length);
        Ok(sealed)
    }

    /// Decrypts several chunks in parallel, in order.
    pub fn chunks(&self, first: u64, count: u64) -> laravel::Result<Vec<Vec<u8>>> {
        if count <= 1 {
            return Ok(vec![self.chunk(first)?]);
        }
        std::thread::scope(|scope| {
            let handles: Vec<_> = (first..first + count)
                .map(|index| scope.spawn(move || self.chunk(index)))
                .collect();
            handles
                .into_iter()
                .map(|handle| {
                    handle
                        .join()
                        .map_err(|_| laravel::Error::msg("A decryption thread crashed."))?
                })
                .collect()
        })
    }

    /// The plaintext of `start..=end` as pieces, trimmed to the range.
    pub fn decrypt_range(&self, start: u64, end: u64) -> laravel::Result<Vec<Vec<u8>>> {
        let mut pieces = Vec::new();
        self.for_each_piece(start, end, 1, |piece| {
            pieces.push(piece);
            Ok(())
        })?;
        Ok(pieces)
    }

    /// Calls `each` with the plaintext of `start..=end`, decrypting `batch` chunks at a time in
    /// parallel. The first chunk is decrypted alone, so playback starts as soon as possible.
    pub fn for_each_piece(
        &self,
        start: u64,
        end: u64,
        batch: u64,
        mut each: impl FnMut(Vec<u8>) -> laravel::Result<()>,
    ) -> laravel::Result<()> {
        if self.len == 0 || start > end {
            return Ok(());
        }
        let last = end.min(self.len - 1) / self.chunk_size;
        let mut index = start / self.chunk_size;
        let mut size = 1;

        while index <= last {
            let count = size.min(last - index + 1);
            for (offset, mut plain) in self.chunks(index, count)?.into_iter().enumerate() {
                let chunk_start = (index + offset as u64) * self.chunk_size;
                let to = ((end - chunk_start + 1) as usize).min(plain.len());
                plain.truncate(to);
                let from = start.saturating_sub(chunk_start) as usize;
                if from > 0 {
                    plain.drain(..from);
                }
                each(plain)?;
            }
            index += count;
            size = batch.max(1);
        }
        Ok(())
    }
}

#[cfg(unix)]
fn read_exact_at(file: &File, buffer: &mut [u8], offset: u64) -> std::io::Result<()> {
    std::os::unix::fs::FileExt::read_exact_at(file, buffer, offset)
}

#[cfg(windows)]
fn read_exact_at(file: &File, mut buffer: &mut [u8], mut offset: u64) -> std::io::Result<()> {
    use std::os::windows::fs::FileExt;
    while !buffer.is_empty() {
        match file.seek_read(buffer, offset)? {
            0 => return Err(std::io::ErrorKind::UnexpectedEof.into()),
            read => {
                buffer = &mut buffer[read..];
                offset += read as u64;
            }
        }
    }
    Ok(())
}

/// The plaintext length of a sealed file of `sealed_len` bytes.
pub fn plain_len(sealed_len: u64) -> u64 {
    plain_len_for(sealed_len, CHUNK)
}

fn plain_len_for(sealed_len: u64, chunk_size: u64) -> u64 {
    let body = sealed_len.saturating_sub(HEADER);
    let chunks = body.div_ceil(chunk_size + TAG);
    body.saturating_sub(chunks * TAG)
}

fn nonce(prefix: &[u8; 16], index: u64) -> XNonce {
    let mut nonce = [0u8; 24];
    nonce[..16].copy_from_slice(prefix);
    nonce[16..].copy_from_slice(&index.to_be_bytes());
    *XNonce::from_slice(&nonce)
}

fn random_prefix() -> [u8; 16] {
    let mut prefix = [0u8; 16];
    OsRng.fill_bytes(&mut prefix);
    prefix
}
