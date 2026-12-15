use laravel::prelude::*;
use laravel::validation::invalid;

use crate::services::downloader::{self, Probe};

#[laravel::input]
#[validate(authenticated)]
pub struct NewProbe {
    #[validate(required, url, max_length(4096))]
    pub url: String,
}

/// Asks the video downloader what a link offers, before importing it.
pub async fn store(Valid(input): Valid<NewProbe>) -> laravel::Result<Json<Probe>> {
    if !downloader::configured() {
        invalid!(url => "Imports are off. Set VAULT_DOWNLOADER_TOKEN to the downloader's API token.");
    }

    match downloader::probe(input.url.trim()).await {
        Ok(Ok(probe)) => Ok(Json(probe)),
        Ok(Err(message)) => invalid!(url => message),
        Err(error) => invalid!(url => error.to_string()),
    }
}
