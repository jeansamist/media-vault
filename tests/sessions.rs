mod support;

use app::models::User;
use laravel::testing::prelude::*;
use support::{PASSWORD, unlocked};

#[laravel::test]
async fn the_first_visit_asks_for_a_profile(app: Application) {
    app.get("/").await.assert_redirect_to("/login");
    app.get("/login").await.assert_redirect_to("/setup");
    app.get("/setup").await.assert_inertia().component("Setup");
}

#[laravel::test]
async fn setup_creates_the_only_profile_and_opens_the_vault(app: Application) -> laravel::Result<()> {
    let session = unlocked(&app).await;

    let owner = User::owner().await?.expect("owner");
    assert_eq!(owner.name, "Ada");
    assert!(!owner.sealed_secret.contains(PASSWORD));

    app.get("/")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .component("Library/Index");
    app.get("/setup").await.assert_redirect_to("/login");
    app.post("/setup")
        .form([
            ("name", "Eve"),
            ("password", "another password"),
            ("password_confirmation", "another password"),
        ])
        .await
        .assert_not_found();
    Ok(())
}

#[laravel::test]
async fn the_password_unlocks_the_vault(app: Application) {
    unlocked(&app).await;

    app.post("/login")
        .form([("password", "not the password")])
        .await
        .assert_invalid(&["password"]);

    let session = app.post("/login").form([("password", PASSWORD)]).await;
    session.assert_redirect_to("/");
    app.get("/").with_cookies_from(&session).await.assert_ok();
}

#[laravel::test]
async fn a_session_without_its_key_is_locked_out(app: Application) -> laravel::Result<()> {
    unlocked(&app).await;
    let owner = User::owner().await?.expect("owner");

    // Signed in, as after a server restart, but the key is no longer in memory...
    app.get("/").acting_as(&owner).await.assert_redirect_to("/login");
    Ok(())
}

#[laravel::test]
async fn locking_forgets_the_key(app: Application) {
    let session = unlocked(&app).await;

    let locked = app.delete("/session").with_cookies_from(&session).await;
    locked.assert_redirect_to("/login");
    app.get("/")
        .with_cookies_from(&locked)
        .await
        .assert_redirect_to("/login");
}

#[laravel::test]
async fn changing_the_password_relocks_the_key(app: Application) {
    let session = unlocked(&app).await;

    app.put("/settings/password")
        .with_cookies_from(&session)
        .form([
            ("current_password", PASSWORD),
            ("password", "a brand new password"),
            ("password_confirmation", "a brand new password"),
        ])
        .await
        .assert_redirect();

    app.post("/login")
        .form([("password", PASSWORD)])
        .await
        .assert_invalid(&["password"]);
    app.post("/login")
        .form([("password", "a brand new password")])
        .await
        .assert_redirect_to("/");
}
