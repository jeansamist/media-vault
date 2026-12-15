use app::services::crypto;
use app::services::sealed_file::{self, CHUNK, Reader};
use app::support::sealed_response::byte_range;
use laravel::testing::prelude::*;

#[test]
fn the_password_unlocks_the_secret_that_opens_file_keys() -> laravel::Result<()> {
    let (keys, _) = crypto::create_keys("a long passphrase")?;
    let file_key = crypto::new_file_key();
    let sealed = crypto::seal_file_key(&keys.public_key, &file_key)?;

    let secret = crypto::unlock("a long passphrase", &keys.kdf_salt, &keys.sealed_secret)?;
    assert_eq!(*secret.open_file_key(&sealed)?, *file_key);

    assert!(crypto::unlock("wrong passphrase!", &keys.kdf_salt, &keys.sealed_secret).is_err());
    Ok(())
}

#[test]
fn changing_the_password_keeps_existing_files_readable() -> laravel::Result<()> {
    let (keys, secret) = crypto::create_keys("first password")?;
    let file_key = crypto::new_file_key();
    let sealed = crypto::seal_file_key(&keys.public_key, &file_key)?;

    let (salt, relocked) = crypto::relock(&secret, "second password")?;
    let reopened = crypto::unlock("second password", &salt, &relocked)?;

    assert_eq!(*reopened.open_file_key(&sealed)?, *file_key);
    assert!(crypto::unlock("first password", &salt, &relocked).is_err());
    Ok(())
}

#[laravel::test]
async fn sealed_files_decrypt_any_range_and_reject_tampering(app: Application) -> laravel::Result<()> {
    let directory = std::env::temp_dir().join(format!("vault-test-{}", laravel::str::uuid()));
    std::fs::create_dir_all(&directory)?;
    let (plain, sealed) = (directory.join("plain"), directory.join("sealed"));
    let bytes: Vec<u8> = (0..(CHUNK * 3 + 777)).map(|i| (i % 251) as u8).collect();
    std::fs::write(&plain, &bytes)?;

    let key = crypto::new_file_key();
    assert_eq!(sealed_file::seal(&plain, &sealed, &key).await?, bytes.len() as u64);
    assert!(
        !std::fs::read(&sealed)?
            .windows(64)
            .any(|window| window == &bytes[1000..1064])
    );

    let mut reader = Reader::open(&sealed, &key).await?;
    assert_eq!(reader.len(), bytes.len() as u64);
    assert_eq!(
        reader.chunk(2).await?,
        bytes[(CHUNK * 2) as usize..(CHUNK * 3) as usize]
    );
    assert_eq!(reader.chunk(3).await?, bytes[(CHUNK * 3) as usize..]);
    assert_eq!(sealed_file::open_bytes(&sealed, &key).await?, bytes);

    let mut tampered = std::fs::read(&sealed)?;
    tampered[100] ^= 1;
    std::fs::write(&sealed, tampered)?;
    assert!(Reader::open(&sealed, &key).await?.chunk(0).await.is_err());

    let wrong = crypto::new_file_key();
    assert!(Reader::open(&sealed, &wrong).await?.chunk(1).await.is_err());

    std::fs::remove_dir_all(directory)?;
    let _ = app;
    Ok(())
}

#[test]
fn range_headers_resolve_against_the_file_size() {
    assert_eq!(byte_range(None, 100), Some((0, 99, false)));
    assert_eq!(byte_range(Some("bytes=0-"), 100), Some((0, 99, true)));
    assert_eq!(byte_range(Some("bytes=10-19"), 100), Some((10, 19, true)));
    assert_eq!(byte_range(Some("bytes=90-500"), 100), Some((90, 99, true)));
    assert_eq!(byte_range(Some("bytes=-10"), 100), Some((90, 99, true)));
    assert_eq!(byte_range(Some("bytes=100-"), 100), None);
}
