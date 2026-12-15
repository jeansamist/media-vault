//! Encrypted files that can be read from any offset, so video can seek without decrypting
//! everything before the playhead.
//!
//! VLT1 files use 64 KiB chunks; VLT2 files use 1 MiB chunks. Both layouts start with a
//! 16-byte random nonce prefix, then independently sealed XChaCha20-Poly1305 chunks. A chunk's
//! nonce is the prefix plus its index, and its associated data is the plaintext length.

use std::io::{Read, Write};
use std::path::Path;

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand_core::{OsRng, RngCore};
use tokio::io::{AsyncReadExt, AsyncSeekExt, SeekFrom};

use crate::services::crypto::FileKey;

const MAGIC_V1: &[u8; 4] = b"VLT1";
const MAGIC_V2: &[u8; 4] = b"VLT2";
const MAGIC: &[u8; 4] = MAGIC_V2;
const HEADER: u64 = 4 + 16;
const LEGACY_CHUNK: u64 = 64 * 1024;
pub const CHUNK: u64 = 1024 * 1024;
const TAG: u64 = 16;

/// Encrypts `source` into `destination` and returns the plaintext size.
pub async fn seal(source: &Path, destination: &Path, key: &FileKey) -> laravel::Result<u64> {
    let (source, destination, key) = (source.to_owned(), destination.to_owned(), key.clone());

    laravel::task::spawn_blocking(move || seal_blocking(&source, &destination, &key)).await?
}

/// Encrypts a small value, like a thumbnail, into one sealed file.
pub async fn seal_bytes(bytes: &[u8], destination: &Path, key: &FileKey) -> laravel::Result<()> {
    let sealed = seal_slice(bytes, key)?;
    tokio::fs::write(destination, sealed).await?;
    Ok(())
}

/// Decrypts a whole sealed file into memory; meant for thumbnails, not videos.
pub async fn open_bytes(path: &Path, key: &FileKey) -> laravel::Result<Vec<u8>> {
    let mut reader = Reader::open(path, key).await?;
    let mut plain = Vec::with_capacity(reader.len() as usize);
    let mut index = 0;
    let chunk_size = reader.chunk_size();

    while index * chunk_size < reader.len() {
        plain.extend(reader.chunk(index).await?);
        index += 1;
    }

    Ok(plain)
}

fn seal_blocking(source: &Path, destination: &Path, key: &FileKey) -> laravel::Result<u64> {
    let mut input = std::io::BufReader::with_capacity(CHUNK as usize * 4, std::fs::File::open(source)?);
    let total = std::fs::metadata(source)?.len();
    let mut output = std::io::BufWriter::with_capacity(CHUNK as usize * 4, std::fs::File::create(destination)?);

    let prefix = random_prefix();
    output.write_all(MAGIC)?;
    output.write_all(&prefix)?;

    let cipher = XChaCha20Poly1305::new((&**key).into());
    let mut buffer = vec![0u8; CHUNK as usize];
    let mut index = 0u64;
    let mut written = 0u64;

    while written < total {
        let length = (total - written).min(CHUNK) as usize;
        input.read_exact(&mut buffer[..length])?;
        output.write_all(&encrypt_chunk(&cipher, &prefix, index, total, &buffer[..length])?)?;
        written += length as u64;
        index += 1;
    }

    output.flush()?;
    Ok(total)
}

fn seal_slice(bytes: &[u8], key: &FileKey) -> laravel::Result<Vec<u8>> {
    let prefix = random_prefix();
    let cipher = XChaCha20Poly1305::new((&**key).into());
    let total = bytes.len() as u64;
    let mut sealed = [MAGIC.as_slice(), &prefix].concat();

    for (index, chunk) in bytes.chunks(CHUNK as usize).enumerate() {
        sealed.extend(encrypt_chunk(&cipher, &prefix, index as u64, total, chunk)?);
    }

    Ok(sealed)
}

/// Random access to a sealed file's plaintext.
pub struct Reader {
    file: tokio::fs::File,
    cipher: XChaCha20Poly1305,
    prefix: [u8; 16],
    len: u64,
    chunk_size: u64,
}

impl Reader {
    pub async fn open(path: &Path, key: &FileKey) -> laravel::Result<Self> {
        let mut file = tokio::fs::File::open(path).await?;
        let sealed_len = file.metadata().await?.len();

        let mut header = [0u8; HEADER as usize];
        file.read_exact(&mut header).await?;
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
    pub async fn chunk(&mut self, index: u64) -> laravel::Result<Vec<u8>> {
        let start = index * self.chunk_size;
        let length = (self.len - start).min(self.chunk_size);
        let mut sealed = vec![0u8; (length + TAG) as usize];

        self.file
            .seek(SeekFrom::Start(HEADER + index * (self.chunk_size + TAG)))
            .await?;
        self.file.read_exact(&mut sealed).await?;

        self.cipher
            .decrypt(
                &nonce(&self.prefix, index),
                Payload {
                    msg: &sealed,
                    aad: &self.len.to_be_bytes(),
                },
            )
            .map_err(|_| laravel::Error::msg("This file was modified or is corrupt."))
    }

    /// The plaintext of `start..=end`, one decrypted chunk at a time.
    pub async fn range(
        &mut self,
        start: u64,
        end: u64,
        mut each: impl AsyncFnMut(Vec<u8>) -> laravel::Result<()>,
    ) -> laravel::Result<()> {
        let mut index = start / self.chunk_size;

        while index * self.chunk_size <= end {
            let chunk = self.chunk(index).await?;
            let chunk_start = index * self.chunk_size;
            let from = start.saturating_sub(chunk_start) as usize;
            let to = ((end - chunk_start + 1) as usize).min(chunk.len());

            each(chunk[from..to].to_vec()).await?;
            index += 1;
        }

        Ok(())
    }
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

fn encrypt_chunk(
    cipher: &XChaCha20Poly1305,
    prefix: &[u8; 16],
    index: u64,
    total: u64,
    plain: &[u8],
) -> laravel::Result<Vec<u8>> {
    cipher
        .encrypt(
            &nonce(prefix, index),
            Payload {
                msg: plain,
                aad: &total.to_be_bytes(),
            },
        )
        .map_err(|_| laravel::Error::msg("Couldn't encrypt the file."))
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
