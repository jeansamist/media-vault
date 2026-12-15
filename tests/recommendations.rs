mod support;

use app::models::{Media, MediaKind, MediaView};
use laravel::db::Json;
use laravel::model::create;
use laravel::testing::prelude::*;
use support::unlocked;

fn tags(values: &[&str]) -> Json<Vec<String>> {
    Json(values.iter().map(|value| (*value).to_owned()).collect())
}

#[laravel::test]
async fn related_media_prefers_rare_shared_tags(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    let anchor = create!(Media::factory() { tags: tags(&["surf", "bali", "video"]) }).await?;
    let common = create!(Media::factory() { tags: tags(&["video"]) }).await?;
    let rare = create!(Media::factory() { tags: tags(&["surf", "bali"]) }).await?;
    for _ in 0..5 {
        create!(Media::factory() { tags: tags(&["video"]) }).await?;
    }

    let page = app
        .get(format!("/media/{}", anchor.id))
        .with_cookies_from(&session)
        .await;
    let page = page.assert_inertia();
    page.equals("related.0.id", rare.id);
    assert_ne!(page.prop("related.0.id").cloned(), Some(json!(common.id)));
    Ok(())
}

#[laravel::test]
async fn views_are_recorded_and_shape_the_feed(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    let liked = create!(Media::factory() { tags: tags(&["cats"]) }).await?;
    let similar = create!(Media::factory() { tags: tags(&["cats"]) }).await?;
    let skipped = create!(Media::factory() { tags: tags(&["cars"]) }).await?;
    let other = create!(Media::factory() { tags: tags(&["cars"]) }).await?;

    let watched = app
        .post(format!("/media/{}/views", liked.id))
        .with_cookies_from(&session)
        .json(json!({ "seconds": 12.5, "duration": 12.5, "surface": "feed" }))
        .await;
    watched.assert_no_content();
    let passed = app
        .post(format!("/media/{}/views", skipped.id))
        .with_cookies_from(&session)
        .json(json!({ "seconds": 0.4, "skipped": true, "surface": "feed" }))
        .await;
    passed.assert_no_content();
    assert_eq!(MediaView::query().count().await?, 2);

    let more = app.get("/feed/more").with_cookies_from(&session).await;
    more.assert_ok();
    let order: Vec<u64> = more
        .json()
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["id"].as_u64().unwrap())
        .collect();

    let position = |id: u64| order.iter().position(|candidate| *candidate == id).unwrap();
    assert!(position(similar.id) < position(other.id), "{order:?}");

    let rest = app
        .get(format!("/feed/more?exclude={},{}", similar.id, liked.id))
        .with_cookies_from(&session)
        .await;
    let rest: Vec<u64> = rest
        .json()
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["id"].as_u64().unwrap())
        .collect();
    assert!(!rest.contains(&similar.id) && !rest.contains(&liked.id));
    Ok(())
}

#[laravel::test]
async fn the_feed_shows_only_videos_and_photos(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    Media::factory().create().await?;
    create!(Media::factory() { kind: MediaKind::Document, mime: "application/pdf" }).await?;

    app.get("/feed")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .component("Feed")
        .has_count("items", 1);
    Ok(())
}
