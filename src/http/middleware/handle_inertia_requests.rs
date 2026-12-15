use laravel::inertia::{self, Props, props};
use laravel::prelude::*;

use crate::models::User;
use crate::services::downloader;

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let owner: Option<User> = request.user().await?;

        Ok(props! {
            name => laravel::config().app.name.clone(),
            owner => owner.map(|owner| owner.name),
            imports_enabled => downloader::configured(),
            status => request.session().ok().and_then(|session| session.get::<String>("status")),
        })
    }

    fn configure(&self, config: inertia::Config) -> inertia::Config {
        config.encrypt_history(true)
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
