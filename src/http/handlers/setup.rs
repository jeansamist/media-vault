use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, props};
use laravel::model::create;
use laravel::prelude::*;

use crate::models::User;
use crate::services::crypto;
use crate::support::keyring;

#[laravel::input]
#[validate(anyone)]
pub struct NewProfile {
    #[validate(required, max_length(80))]
    pub name: String,
    #[validate(required, min_length(10), confirmed)]
    pub password: Password,
}

/// The first-run screen. There's only ever one profile, so once it exists this page is gone.
pub async fn create() -> laravel::Result<Response> {
    if User::owner().await?.is_some() {
        return Ok(Redirect::to("/login").into_response());
    }

    Ok(inertia::render("Setup", props! {}).into_response())
}

pub async fn store(auth: Auth<User>, session: Session, Valid(form): Valid<NewProfile>) -> laravel::Result<Redirect> {
    laravel::abort_if(User::owner().await?.is_some(), 404)?;

    let (keys, secret) = crypto::create_keys(form.password.as_str())?;
    let owner = create!(User {
        name: form.name.trim(),
        password: &form.password,
        kdf_salt: keys.kdf_salt,
        public_key: keys.public_key,
        sealed_secret: keys.sealed_secret,
    })
    .await?;

    auth.login(&owner).await?;
    keyring::keep(&session, secret);

    Ok(Redirect::to("/").with(
        "status",
        "Your vault is ready. Everything you add is encrypted with your password.",
    ))
}
