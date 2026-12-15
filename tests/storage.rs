mod support;

use app::console::sweep_storage;
use app::models::{Analysis, Media};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::process;
use laravel::testing::prelude::*;
use support::{ffprobe_output, unlocked};

#[laravel::test]
async fn the_same_file_is_only_stored_once(app: Application) -> laravel::Result<()> {
    let _processes = process::fake()
        .with("ffprobe *", process::result().output(ffprobe_output()))
        .with("ffmpeg *", process::result().output("jpeg-bytes"));
    let session = unlocked(&app).await;
    let video: Vec<u8> = (0..50_000u32).map(|i| b'a' + (i % 26) as u8).collect();

    let upload = |name: &'static str| {
        app.post("/media")
            .with_cookies_from(&session)
            .attach("file", Attachment::from_data(video.clone(), name))
    };
    upload("Holiday.mp4").await.assert_redirect();
    let original = Media::query().first().await?.expect("media");

    let again = upload("Holiday (copy).mp4").await;
    again.assert_redirect_to(format!("/media/{}", original.id));
    assert_eq!(Media::query().count().await?, 1);

    let other: Vec<u8> = video.iter().rev().copied().collect();
    app.post("/media")
        .with_cookies_from(&session)
        .attach("file", Attachment::from_data(other, "Other.mp4"))
        .await
        .assert_redirect();
    assert_eq!(Media::query().count().await?, 2);
    Ok(())
}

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
