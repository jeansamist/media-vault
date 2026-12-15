use laravel::auth::{Authenticatable, RememberToken};
use laravel::hash::PasswordHash;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::services::crypto;

/// The vault's one owner. Besides the login hash, the profile holds the vault's key pair: the
/// public key that seals new files and the secret locked under the password.
#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: u64,
    #[auth(username)]
    pub name: String,
    #[serde(skip)]
    pub password: PasswordHash,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    #[serde(skip)]
    pub kdf_salt: String,
    #[serde(skip)]
    pub public_key: String,
    #[serde(skip)]
    pub sealed_secret: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl User {
    /// The owner, once the first-run setup is done.
    pub async fn owner() -> laravel::Result<Option<User>> {
        User::query().first().await
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        let (keys, _) = crypto::create_keys("password").expect("vault keys");

        create!(User {
            name: fake.name(),
            password: "password",
            kdf_salt: keys.kdf_salt,
            public_key: keys.public_key,
            sealed_secret: keys.sealed_secret,
        })
    }
}
