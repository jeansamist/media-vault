mod support;

use app::console::sweep_storage;
use app::models::{Analysis, Media};
use laravel::model::create;
use laravel::testing::prelude::*;
use support::unlocked;

#[laravel::test]
async fn the_sweep_removes_leftover_plain_copies_only(app: Application) -> laravel::Result<()> {
    unlocked(&app).await;
    let analyzed = create!(Media::factory() { analysis: Analysis::Done }).await?;
    let waiting = Media::factory().create().await?;
    for media in [&analyzed, &waiting] {
        std::fs::create_dir_all(media.staging_path().parent().unwrap())?;
        std::fs::write(media.staging_path(), b"plain")?;
    }
    let orphan = app::models::storage().join("staging").join("999999");
    std::fs::write(&orphan, b"plain")?;

    sweep_storage().await?;

    assert!(!analyzed.staging_path().exists());
    assert!(!orphan.exists());
    assert!(waiting.staging_path().exists(), "analysis still needs this copy");
    Ok(())
}
