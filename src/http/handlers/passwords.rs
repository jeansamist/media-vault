use laravel::auth::{Auth, Authenticated};
use laravel::hash::Password;
use laravel::model::update;
use laravel::prelude::*;

use crate::models::User;
use crate::services::crypto;
use crate::support::keyring;

#[laravel::input]
#[validate(authenticated)]
pub struct NewPassword {
    #[validate(required, current_password)]
    pub current_password: Password,
    #[validate(required, min_length(10), confirmed)]
    pub password: Password,
}

/// Re-locks the vault's key under the new password. Files don't need re-encrypting: their keys
/// are sealed to the key pair, which stays the same.
pub async fn update(
    auth: Auth<User>,
    owner: Authenticated<User>,
    session: Session,
    Valid(form): Valid<NewPassword>,
) -> laravel::Result<Redirect> {
    let mut owner = (*owner).clone();
    let secret = crypto::unlock(form.current_password.as_str(), &owner.kdf_salt, &owner.sealed_secret)?;
    let (kdf_salt, sealed_secret) = crypto::relock(&secret, form.password.as_str())?;

    update!(owner {
        kdf_salt: kdf_salt,
        sealed_secret: sealed_secret
    })
    .await?;
    auth.update_password(&form.password).await?;

    keyring::forget_all();
    keyring::keep(&session, secret);

    Ok(Redirect::back().with("status", "Password changed. Other devices have to sign in again."))
}
