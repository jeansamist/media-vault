//! Its own test binary: tests in one binary share the vault's storage folder, and these
//! uploads would collide with other tests' files of the same media id.

mod support;

use app::models::Media;
use laravel::http::client::Attachment;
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
    upload("Holiday.mp4").await.assert_redirect_to("/uploads");
    let original = Media::query().first().await?.expect("media");
    assert_eq!(original.content_hash.as_deref().map(str::len), Some(64));

    upload("Holiday (copy).mp4").await.assert_redirect_to("/uploads");
    assert_eq!(
        Media::query().count().await?,
        1,
        "the copy is dropped once its fingerprint matches"
    );

    let other: Vec<u8> = video.iter().rev().copied().collect();
    app.post("/media")
        .with_cookies_from(&session)
        .attach("file", Attachment::from_data(other, "Other.mp4"))
        .await
        .assert_redirect();
    assert_eq!(Media::query().count().await?, 2);
    Ok(())
}
