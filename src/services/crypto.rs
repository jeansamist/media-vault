//! The vault's keys. The password never encrypts files directly: it unlocks one X25519 secret,
//! and every file has its own random key sealed to that secret's public half. New files can be
//! sealed without the password (uploads, background imports), but only an unlocked session can
//! open them.

use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use hkdf::Hkdf;
use rand_core::{OsRng, RngCore};
use sha2::Sha256;
use x25519_dalek::{PublicKey, StaticSecret};
use zeroize::Zeroizing;

const SECRET_CONTEXT: &[u8] = b"vault/secret/v1";
const FILE_KEY_CONTEXT: &[u8] = b"vault/file-key/v1";

/// A wrong password, or a key that was tampered with.
#[derive(Debug, thiserror::Error)]
#[error("The password is incorrect.")]
pub struct WrongPassword;

/// A random per-file key.
pub type FileKey = Zeroizing<[u8; 32]>;

/// The unlocked secret that opens every file key.
pub struct VaultSecret(StaticSecret);

/// What the profile stores: everything needed to unlock the vault, none of it usable without the password.
pub struct LockedKeys {
    pub kdf_salt: String,
    pub public_key: String,
    pub sealed_secret: String,
}

/// Creates the vault's key pair and locks its secret with `password`.
pub fn create_keys(password: &str) -> laravel::Result<(LockedKeys, VaultSecret)> {
    let secret = StaticSecret::random_from_rng(OsRng);
    let public = PublicKey::from(&secret);
    let (kdf_salt, sealed_secret) = lock_secret(&secret, password)?;

    let keys = LockedKeys {
        kdf_salt,
        public_key: BASE64.encode(public.as_bytes()),
        sealed_secret,
    };

    Ok((keys, VaultSecret(secret)))
}

/// Locks an unlocked secret again under a new password, for password changes.
pub fn relock(secret: &VaultSecret, password: &str) -> laravel::Result<(String, String)> {
    lock_secret(&secret.0, password)
}

/// Opens the vault's secret with the password.
pub fn unlock(password: &str, kdf_salt: &str, sealed_secret: &str) -> laravel::Result<VaultSecret> {
    let salt = decode(kdf_salt)?;
    let sealed = decode(sealed_secret)?;
    if sealed.len() < 24 {
        return Err(WrongPassword.into());
    }

    let key = derive_key(password, &salt)?;
    let (nonce, ciphertext) = sealed.split_at(24);
    let bytes = Zeroizing::new(
        XChaCha20Poly1305::new((&*key).into())
            .decrypt(
                XNonce::from_slice(nonce),
                Payload {
                    msg: ciphertext,
                    aad: SECRET_CONTEXT,
                },
            )
            .map_err(|_| WrongPassword)?,
    );
    let bytes: [u8; 32] = bytes.as_slice().try_into().map_err(|_| WrongPassword)?;

    Ok(VaultSecret(StaticSecret::from(bytes)))
}

/// A fresh random key for one file.
pub fn new_file_key() -> FileKey {
    let mut key = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(&mut *key);
    key
}

/// Seals a file key to the vault's public key: an ephemeral X25519 exchange, HKDF, then XChaCha20-Poly1305.
pub fn seal_file_key(public_key: &str, file_key: &FileKey) -> laravel::Result<String> {
    let public: [u8; 32] = decode(public_key)?
        .try_into()
        .map_err(|_| laravel::Error::msg("The vault's public key is malformed."))?;
    let public = PublicKey::from(public);

    let ephemeral = StaticSecret::random_from_rng(OsRng);
    let ephemeral_public = PublicKey::from(&ephemeral);
    let wrap_key = exchange_key(&ephemeral, &public, &ephemeral_public);

    let nonce = random_nonce();
    let ciphertext = XChaCha20Poly1305::new((&*wrap_key).into())
        .encrypt(
            XNonce::from_slice(&nonce),
            Payload {
                msg: file_key.as_slice(),
                aad: FILE_KEY_CONTEXT,
            },
        )
        .map_err(|_| laravel::Error::msg("Couldn't seal the file key."))?;

    Ok(BASE64.encode([ephemeral_public.as_bytes().as_slice(), &nonce, &ciphertext].concat()))
}

impl VaultSecret {
    /// Opens a file key sealed with [`seal_file_key`].
    pub fn open_file_key(&self, sealed: &str) -> laravel::Result<FileKey> {
        let sealed = decode(sealed)?;
        if sealed.len() != 32 + 24 + 32 + 16 {
            return Err(laravel::Error::msg("This file's key is malformed."));
        }

        let (ephemeral_public, rest) = sealed.split_at(32);
        let (nonce, ciphertext) = rest.split_at(24);
        let ephemeral_public = PublicKey::from(<[u8; 32]>::try_from(ephemeral_public).expect("32 bytes"));
        let wrap_key = exchange_key(&self.0, &ephemeral_public, &ephemeral_public);

        let bytes = Zeroizing::new(
            XChaCha20Poly1305::new((&*wrap_key).into())
                .decrypt(
                    XNonce::from_slice(nonce),
                    Payload {
                        msg: ciphertext,
                        aad: FILE_KEY_CONTEXT,
                    },
                )
                .map_err(|_| laravel::Error::msg("This file's key doesn't belong to this vault."))?,
        );

        let mut key = Zeroizing::new([0u8; 32]);
        key.copy_from_slice(&bytes);
        Ok(key)
    }
}

fn lock_secret(secret: &StaticSecret, password: &str) -> laravel::Result<(String, String)> {
    let mut salt = [0u8; 16];
    OsRng.fill_bytes(&mut salt);
    let key = derive_key(password, &salt)?;

    let nonce = random_nonce();
    let ciphertext = XChaCha20Poly1305::new((&*key).into())
        .encrypt(
            XNonce::from_slice(&nonce),
            Payload {
                msg: secret.as_bytes(),
                aad: SECRET_CONTEXT,
            },
        )
        .map_err(|_| laravel::Error::msg("Couldn't lock the vault's key."))?;

    Ok((
        BASE64.encode(salt),
        BASE64.encode([nonce.as_slice(), &ciphertext].concat()),
    ))
}

/// Argon2id with 64 MiB of memory, so each guess at the password is expensive.
fn derive_key(password: &str, salt: &[u8]) -> laravel::Result<Zeroizing<[u8; 32]>> {
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|error| laravel::Error::msg(error.to_string()))?;
    let mut key = Zeroizing::new([0u8; 32]);

    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut *key)
        .map_err(|error| laravel::Error::msg(error.to_string()))?;

    Ok(key)
}

/// The shared key both sides of the exchange derive. Binding the ephemeral public key into
/// HKDF ties each sealed key to its own exchange.
fn exchange_key(secret: &StaticSecret, their_public: &PublicKey, ephemeral_public: &PublicKey) -> Zeroizing<[u8; 32]> {
    let shared = secret.diffie_hellman(their_public);
    let mut key = Zeroizing::new([0u8; 32]);

    Hkdf::<Sha256>::new(Some(ephemeral_public.as_bytes()), shared.as_bytes())
        .expand(FILE_KEY_CONTEXT, &mut *key)
        .expect("32 bytes is a valid HKDF length");

    key
}

fn random_nonce() -> [u8; 24] {
    let mut nonce = [0u8; 24];
    OsRng.fill_bytes(&mut nonce);
    nonce
}

fn decode(value: &str) -> laravel::Result<Vec<u8>> {
    BASE64
        .decode(value)
        .map_err(|_| laravel::Error::msg("A stored key isn't valid base64."))
}
