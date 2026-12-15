mod support;

use app::models::{Analysis, Media, MediaKind, MediaStatus};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::process;
use laravel::testing::prelude::*;
use support::{ffprobe_output, unlocked};

#[laravel::test]
async fn uploads_are_encrypted_then_analyzed_in_the_background(app: Application) -> laravel::Result<()> {
    let _processes = process::fake()
        .with("ffprobe *", process::result().output(ffprobe_output()))
        .with("ffmpeg *", process::result().output("jpeg-bytes"));
    let session = unlocked(&app).await;
    let video: Vec<u8> = (0..200_000u32).map(|i| b'a' + (i % 26) as u8).collect();

    app.post("/media")
        .with_cookies_from(&session)
        .attach("file", Attachment::from_data(video.clone(), "Holiday clip.mp4"))
        .form([("tags[]", "Family"), ("tags[]", "beach ")])
        .await
        .assert_redirect();

    let media = Media::query().first().await?.expect("media");
    assert_eq!(media.title, "Holiday clip");
    assert_eq!(media.status, MediaStatus::Ready);
    assert_eq!(media.size, video.len() as u64);
    assert_eq!(media.analysis, Analysis::Done);
    assert_eq!(media.duration, Some(10.0));
    assert_eq!(media.width, Some(1280));
    assert_eq!(*media.tags, vec!["family".to_owned(), "beach".to_owned()]);
    assert!(media.has_thumbnail());
    assert!(!media.staging_path().exists());

    let on_disk = std::fs::read(media.sealed_path())?;
    assert!(!on_disk.windows(32).any(|window| window == &video[5000..5032]));

    let whole = app
        .get(format!("/media/{}/stream", media.id))
        .with_cookies_from(&session)
        .await;
    whole.assert_ok();
    assert_eq!(whole.text().as_bytes(), video.as_slice());

    let part = app
        .get(format!("/media/{}/stream", media.id))
        .with_cookies_from(&session)
        .header("range", "bytes=70000-70009")
        .await;
    part.assert_status(206)
        .assert_header("content-range", &format!("bytes 70000-70009/{}", video.len()));
    assert_eq!(part.text().as_bytes(), &video[70000..70010]);

    let thumbnail = app
        .get(format!("/media/{}/thumbnail", media.id))
        .with_cookies_from(&session)
        .await;
    thumbnail.assert_ok();
    assert_eq!(thumbnail.text(), "jpeg-bytes");

    app.get(format!("/media/{}/file", media.id))
        .with_cookies_from(&session)
        .await
        .assert_ok()
        .assert_header_contains("content-disposition", "Holiday clip.mp4");

    app.delete(format!("/media/{}", media.id))
        .with_cookies_from(&session)
        .await
        .assert_redirect_to("/trash");
    // Trashed media keeps its file for 30 days, so it can be restored...
    assert!(media.sealed_path().exists());
    Ok(())
}

#[laravel::test]
async fn media_pages_show_related_items_by_shared_tags(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    let video =
        create!(Media::factory() { tags: laravel::db::Json(vec!["beach".to_owned(), "family".to_owned()]) }).await?;
    let photo = create!(Media::factory() { kind: MediaKind::Image, mime: "image/jpeg", tags: laravel::db::Json(vec!["beach".to_owned()]) }).await?;
    create!(Media::factory() { tags: laravel::db::Json(vec!["cars".to_owned()]) }).await?;

    app.get(format!("/media/{}", video.id))
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .component("Media/Show")
        .equals("media.id", video.id)
        .equals("related.0.id", photo.id)
        .missing("media.sealed_key");
    Ok(())
}

#[laravel::test]
async fn the_library_filters_by_kind_and_tag(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    create!(Media::factory() { tags: laravel::db::Json(vec!["beach".to_owned()]) }).await?;
    create!(Media::factory() { kind: MediaKind::Image, mime: "image/png", tags: laravel::db::Json(vec!["beach".to_owned()]) }).await?;
    create!(Media::factory() { tags: laravel::db::Json(vec!["cars".to_owned()]) }).await?;

    app.get("/?kind=video")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .has_count("media", 2);
    app.get("/?tag=beach")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .has_count("media", 2);
    app.get("/?kind=image&tag=beach")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .has_count("media", 1);
    Ok(())
}

#[laravel::test]
async fn guests_cannot_stream(app: Application) -> laravel::Result<()> {
    unlocked(&app).await;
    let media = Media::factory().create().await?;

    app.get(format!("/media/{}/stream", media.id))
        .await
        .assert_redirect_to("/login");
    Ok(())
}
