mod support;

use app::jobs::ImportMedia;
use app::models::{Analysis, Folder, Media, MediaStatus};
use laravel::http::client;
use laravel::model::create;
use laravel::process;
use laravel::queue;
use laravel::testing::prelude::*;
use support::{ffprobe_output, unlocked};

fn remote(status: &str) -> serde_json::Value {
    json!({
        "id": 42, "status": status, "downloaded_bytes": 6, "total_bytes": 6,
        "file_name": "Talk.mp4", "format_ext": "mp4", "error": null,
    })
}

#[laravel::test]
async fn links_are_probed_through_the_downloader(app: Application) {
    let http = client::fake().with(
        "downloader.test/api/v1/probes",
        client::response().json(json!({
            "id": "probe-1", "url": "https://videos.example.com/1", "title": "Talk", "thumbnail": null,
            "duration": 6.0, "uploader": null, "extractor": "Generic", "tags": ["talk"],
            "formats": [{ "id": "f1", "kind": "muxed", "label": "720p", "height": 720, "fps": 30, "ext": "mp4",
                          "vcodec": "avc1", "acodec": "mp4a", "filesize": 6, "filesize_estimated": false, "engine": "rust-segmented" }],
        })),
    );
    let session = unlocked(&app).await;

    app.post("/probes")
        .with_cookies_from(&session)
        .json(json!({ "url": "https://videos.example.com/1" }))
        .await
        .assert_ok()
        .assert_json_path("formats.0.label", "720p");

    http.assert_sent(|request| request.header("authorization") == Some("Bearer test-token"));
}

#[laravel::test]
async fn imports_follow_the_download_then_encrypt_it(app: Application) -> laravel::Result<()> {
    let _http = client::fake()
        .with(
            "downloader.test/api/v1/downloads",
            client::response().status(201).json(remote("queued")),
        )
        .with(
            "downloader.test/api/v1/downloads/42/file",
            client::response().body("abcdef"),
        )
        .with(
            "downloader.test/api/v1/downloads/42",
            client::response().json(remote("completed")),
        );
    let _processes = process::fake()
        .with("ffprobe *", process::result().output(ffprobe_output()))
        .with("ffmpeg *", process::result().output("jpeg"));
    let queue = queue::fake().only::<ImportMedia>();
    let session = unlocked(&app).await;

    app.post("/imports")
        .with_cookies_from(&session)
        .form([
            ("probe_id", "probe-1"),
            ("format_id", "f1"),
            ("url", "https://www.youtube.com/watch?v=1"),
            ("title", "Talk"),
            ("tags[]", "conference"),
            ("tags[]", "talk"),
        ])
        .await
        .assert_redirect_to("/");

    let media = Media::query().first().await?.expect("media");
    assert_eq!(media.status, MediaStatus::Importing);
    queue.assert_pushed::<ImportMedia>();

    app.job(ImportMedia { media: media.clone() }).await.assert_succeeded();

    let imported = Media::find_or_fail(media.id).await?;
    assert_eq!(imported.status, MediaStatus::Ready);
    assert_eq!(imported.size, 6);
    assert_eq!(imported.file_name, "Talk.mp4");
    assert_eq!(imported.analysis, Analysis::Done);
    assert_eq!(*imported.tags, vec!["conference".to_owned(), "talk".to_owned()]);
    let folder = Folder::find_or_fail(imported.folder_id.expect("site folder")).await?;
    assert_eq!(
        (folder.name.as_str(), folder.site.as_deref()),
        ("YouTube", Some("youtube.com"))
    );

    let played = app
        .get(format!("/media/{}/stream", imported.id))
        .with_cookies_from(&session)
        .await;
    played.assert_ok();
    assert_eq!(played.text(), "abcdef");
    Ok(())
}

#[laravel::test]
async fn failed_downloads_fail_the_import(app: Application) -> laravel::Result<()> {
    let _http = client::fake().with(
        "downloader.test/api/v1/downloads/42",
        client::response().json(json!({ "id": 42, "status": "failed", "error": "HTTP Error 403" })),
    );
    unlocked(&app).await;
    let media = create!(Media::factory() { status: MediaStatus::Importing, remote_id: Some(42_u64) }).await?;

    app.job(ImportMedia { media: media.clone() }).await.assert_succeeded();

    let failed = Media::find_or_fail(media.id).await?;
    assert_eq!(failed.status, MediaStatus::Failed);
    assert_eq!(failed.error.as_deref(), Some("HTTP Error 403"));
    Ok(())
}
