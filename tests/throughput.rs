//! Measures encryption and streaming speed: `cargo test --test throughput -- --ignored --nocapture`.

use std::time::Instant;

use app::services::{crypto, sealed_file};
use laravel::testing::prelude::*;

const SIZE: usize = 256 * 1024 * 1024;

#[laravel::test]
#[ignore = "benchmark"]
async fn sealing_and_reading_throughput(app: Application) {
    let _ = &app;
    let directory = std::env::temp_dir().join(format!("vault-bench-{}", std::process::id()));
    std::fs::create_dir_all(&directory).unwrap();
    let plain = directory.join("plain.bin");
    let sealed = directory.join("sealed.bin");
    let data: Vec<u8> = (0..SIZE).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect();
    std::fs::write(&plain, &data).unwrap();
    let key = crypto::new_file_key();

    let started = Instant::now();
    sealed_file::seal(&plain, &sealed, &key).await.unwrap();
    report("seal", started);

    let started = Instant::now();
    let reader = sealed_file::Reader::open(&sealed, &key).await.unwrap();
    let mut total = 0;
    reader
        .for_each_piece(0, SIZE as u64 - 1, 16, |piece| {
            total += piece.len();
            Ok(())
        })
        .unwrap();
    assert_eq!(total, SIZE);
    report("read", started);

    std::fs::remove_dir_all(directory).unwrap();
}

fn report(what: &str, started: Instant) {
    let seconds = started.elapsed().as_secs_f64();
    println!(
        "{what}: {:.0} MB/s ({seconds:.2}s for {} MB)",
        SIZE as f64 / 1e6 / seconds,
        SIZE / 1_000_000
    );
}
