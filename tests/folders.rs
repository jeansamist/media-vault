mod support;

use app::models::{Folder, Media, site_name};
use laravel::model::create;
use laravel::testing::prelude::*;
use support::unlocked;

#[test]
fn sites_get_readable_folder_names() {
    assert_eq!(site_name("youtube.com"), "YouTube");
    assert_eq!(site_name("m.youtube.com"), "YouTube");
    assert_eq!(site_name("vimeo.com"), "Vimeo");
    assert_eq!(site_name("archive.org"), "Archive");
}

#[laravel::test]
async fn site_folders_are_reused_after_being_renamed(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    let folder = Folder::for_site("www.vimeo.com").await?;

    app.patch(format!("/folders/{}", folder.id))
        .with_cookies_from(&session)
        .form([("name", "Short films")])
        .await
        .assert_redirect();

    let again = Folder::for_site("vimeo.com").await?;
    assert_eq!(again.id, folder.id);
    assert_eq!(again.name, "Short films");
    Ok(())
}

#[laravel::test]
async fn folders_nest_but_never_inside_themselves(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    let outer = create!(Folder::factory() { name: "Trips" }).await?;
    let inner = create!(Folder::factory() { name: "2026", parent_id: Some(outer.id) }).await?;

    app.patch(format!("/folders/{}", outer.id))
        .with_cookies_from(&session)
        .form([("name", "Trips"), ("parent_id", &inner.id.to_string())])
        .await
        .assert_invalid(&["parent_id"]);

    app.get(format!("/?folder={}", outer.id))
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("folder.name", "Trips")
        .equals("subfolders.0.name", "2026");
    Ok(())
}

#[laravel::test]
async fn media_moves_between_folders_and_survives_folder_deletion(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;
    let outer = create!(Folder::factory() { name: "Trips" }).await?;
    let inner = create!(Folder::factory() { name: "Beach", parent_id: Some(outer.id) }).await?;
    let media = Media::factory().create().await?;

    app.put(format!("/media/{}/location", media.id))
        .with_cookies_from(&session)
        .form([("folder_id", &inner.id.to_string())])
        .await
        .assert_redirect();
    assert_eq!(Media::find_or_fail(media.id).await?.folder_id, Some(inner.id));

    app.delete(format!("/folders/{}", inner.id))
        .with_cookies_from(&session)
        .await
        .assert_redirect();
    assert_eq!(Media::find_or_fail(media.id).await?.folder_id, Some(outer.id));
    Ok(())
}
