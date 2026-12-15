use laravel::prelude::*;
use laravel::validation::invalid;

use crate::services::downloader::{self, Probe};

#[laravel::input]
#[validate(authenticated)]
pub struct NewProbe {
    #[validate(required, url, max_length(4096))]
    pub url: String,
    /// A token the page picked, to poll the probe's stage while it waits.
    #[validate(max_length(64))]
    pub progress: Option<String>,
}

/// Reads what a link offers, before importing it.
pub async fn store(Valid(input): Valid<NewProbe>) -> laravel::Result<Json<Probe>> {
    if !downloader::configured() {
        invalid!(url => "Imports need the link extractor. Run: bash extractor/setup.sh");
    }

    match downloader::probe(input.url.trim(), input.progress.as_deref()).await {
        Ok(Ok(probe)) => Ok(Json(probe)),
        Ok(Err(message)) => invalid!(url => message),
        Err(error) => invalid!(url => error.to_string()),
    }
}
