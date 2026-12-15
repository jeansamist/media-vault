use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Inertia, props};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::validation::{ValidRequest, invalid};

use crate::models::User;
use crate::services::crypto;
use crate::support::keyring;

#[laravel::input]
#[validate(anyone)]
pub struct Unlock {
    #[validate(required)]
    pub password: Password,
}

#[laravel::auth::page(login)]
pub async fn create() -> laravel::Result<Response> {
    let Some(owner) = User::owner().await? else {
        return Ok(Redirect::to("/setup").into_response());
    };

    Ok(inertia::render("Login", props! { owner_name => owner.name }).into_response())
}

/// Signs in and unlocks the vault's key with the same password.
pub async fn store(auth: Auth<User>, session: Session, unlock: ValidRequest<Unlock>) -> laravel::Result<Redirect> {
    let owner = User::owner().await?.or_abort(404)?;
    let limit = Limit::per_minute(5);
    let key = format!("unlock:{}", unlock.request().ip());
    rate_limit::check(&key, limit).await??;

    if auth.validate(&owner.name, &unlock.password).await?.is_none() {
        rate_limit::hit(&key, limit).await?;
        invalid!(password => "That password isn't right.");
    }

    let secret = crypto::unlock(unlock.password.as_str(), &owner.kdf_salt, &owner.sealed_secret)?;
    rate_limit::clear(&key).await?;

    auth.login(&owner).await?;
    keyring::keep(&session, secret);

    Ok(Redirect::intended(super::library::index, ()))
}

/// Locks the vault: the key is dropped from memory along with the session.
pub async fn destroy(auth: Auth<User>, session: Session, inertia: Inertia) -> laravel::Result<Redirect> {
    keyring::forget(&session);
    auth.logout().await?;
    inertia.clear_history();

    Ok(Redirect::to("/login").with("status", "Vault locked."))
}
