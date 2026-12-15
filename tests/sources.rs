mod support;

use app::console::check_sources;
use app::jobs::import_instagram::hashtags;
use app::jobs::{CheckSource, ImportInstagram};
use app::models::{Folder, InstagramImport, Media, RunStatus, SeenItem, Source};
use laravel::http::client;
use laravel::model::create;
use laravel::process;
use laravel::queue;
use laravel::testing::prelude::*;
use support::unlocked;

#[laravel::test]
async fn watching_a_site_queues_a_first_check(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let session = unlocked(&app).await;

    let response = app
        .post("/sources")
        .with_cookies_from(&session)
        .form([("url", "https://www.example-photos.com/")])
        .await;
    response.assert_redirect_to("/sources");

    let source = Source::query().first().await?.expect("source");
    assert_eq!(source.name, "Example-photos");
    assert_eq!(source.status, RunStatus::Queued);
    queue.assert_pushed::<CheckSource>();
    Ok(())
}

#[laravel::test]
async fn checks_import_only_new_media_with_page_tags(app: Application) -> laravel::Result<()> {
    unlocked(&app).await;
    let directory = std::env::temp_dir().join(format!("vault-crawl-{}", laravel::str::uuid()));
    std::fs::create_dir_all(&directory)?;
    let photo = directory.join("photo.jpg");
    std::fs::write(&photo, b"a real photo")?;

    let crawl = json!({ "pages": 2, "items": [
        { "kind": "image", "url": "https://example.com/p/1.jpg", "page": "https://example.com/p", "title": "Lake at dawn",
          "tags": ["lake", "Dawn"], "file": photo.to_string_lossy(), "width": 1600, "height": 900 },
        { "kind": "image", "url": "https://example.com/p/seen.jpg", "page": "https://example.com/p", "title": "Old",
          "tags": [], "file": photo.to_string_lossy(), "width": 1600, "height": 900 },
    ]});
    let _processes = process::fake()
        .with("*crawler.py crawl *", process::result().output(crawl.to_string()))
        .with("ffprobe *", process::result().output("{}"))
        .with("ffmpeg *", process::result().exit_code(1));
    SeenItem::remember("https://example.com/p/seen.jpg", None, None).await?;
    let source = create!(Source {
        url: "https://example.com",
        name: "Example",
        folder_id: None::<u64>,
        active: true,
        max_pages: 5_u32,
        last_checked_at: None::<laravel::time::Timestamp>,
        last_error: None::<String>,
    })
    .await?;

    app.job(CheckSource { source: source.clone() }).await.assert_succeeded();

    let checked = Source::find_or_fail(source.id).await?;
    assert_eq!((checked.status, checked.last_found), (RunStatus::Done, 1));
    let media = Media::query().get().await?;
    assert_eq!(media.len(), 1);
    assert_eq!(media[0].title, "Lake at dawn");
    assert_eq!(*media[0].tags, vec!["lake".to_owned(), "dawn".to_owned()]);
    let folder = Folder::find_or_fail(media[0].folder_id.unwrap()).await?;
    assert_eq!(folder.site.as_deref(), Some("example.com"));

    let _ = std::fs::remove_dir_all(directory);
    Ok(())
}

#[laravel::test]
async fn the_hourly_check_waits_for_the_internet(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    unlocked(&app).await;
    create!(Source {
        url: "https://example.com",
        name: "Example",
        folder_id: None::<u64>,
        active: true,
        max_pages: 5_u32,
        last_checked_at: None::<laravel::time::Timestamp>,
        last_error: None::<String>,
    })
    .await?;

    let offline = client::fake().with("*", client::response().status(503));
    check_sources().await?;
    queue.assert_nothing_pushed();
    drop(offline);

    let _online = client::fake().with("*", client::response().status(204));
    check_sources().await?;
    queue.assert_pushed::<CheckSource>();
    Ok(())
}

#[laravel::test]
async fn instagram_links_only(app: Application) {
    let queue = queue::fake();
    let session = unlocked(&app).await;

    let wrong = app
        .post("/instagram-imports")
        .with_cookies_from(&session)
        .form([("url", "https://example.com/u")])
        .await;
    wrong.assert_invalid(&["url"]);

    let right = app
        .post("/instagram-imports")
        .with_cookies_from(&session)
        .form([("url", "https://www.instagram.com/nasa/")])
        .await;
    right.assert_redirect_to("/sources");
    queue.assert_pushed::<ImportInstagram>();
}

#[laravel::test]
async fn instagram_imports_without_results_explain_why(app: Application) -> laravel::Result<()> {
    unlocked(&app).await;
    let _processes = process::fake().with(
        "*gallery-dl *",
        process::result()
            .error_output("[instagram][error] HttpError: 401 Unauthorized")
            .exit_code(1),
    );
    let import = create!(InstagramImport {
        url: "https://www.instagram.com/nasa/",
        folder_id: None::<u64>,
        error: None::<String>
    })
    .await?;

    app.job(ImportInstagram { import: import.clone() })
        .await
        .assert_succeeded();

    let failed = InstagramImport::find_or_fail(import.id).await?;
    assert_eq!(failed.status, RunStatus::Failed);
    assert!(failed.error.unwrap().contains("401"));
    Ok(())
}

#[test]
fn captions_become_tags() {
    assert_eq!(
        hashtags("Sunset run #beach #Golden_Hour, #sea!"),
        vec!["beach", "Golden_Hour", "sea"]
    );
}
