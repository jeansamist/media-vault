mod support;

use app::models::Media;
use laravel::model::create;
use laravel::testing::prelude::*;
use support::unlocked;

#[laravel::test]
async fn a_selection_is_restored_or_deleted_together(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    let mut trashed = Vec::new();
    for _ in 0..3 {
        trashed.push(create!(Media::factory() { trashed_at: Some(laravel::now()) }).await?);
    }
    let kept = Media::factory().create().await?;

    app.patch("/trash/selection")
        .with_cookies_from(&session)
        .json(json!({ "ids": [trashed[0].id] }))
        .await
        .assert_redirect_to("/trash");
    assert!(
        Media::find(trashed[0].id)
            .await?
            .expect("restored")
            .trashed_at
            .is_none()
    );

    app.delete("/trash/selection")
        .with_cookies_from(&session)
        .json(json!({ "ids": [], "all": true }))
        .await
        .assert_redirect_to("/trash");
    assert!(Media::find(trashed[1].id).await?.is_none());
    assert!(Media::find(trashed[2].id).await?.is_none());
    assert!(Media::find(trashed[0].id).await?.is_some(), "restored items stay");
    assert!(Media::find(kept.id).await?.is_some(), "only trashed items are deleted");
    Ok(())
}
