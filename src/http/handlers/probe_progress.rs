use laravel::prelude::*;
use serde::Serialize;

use crate::services::downloader;

#[derive(Serialize)]
pub struct ProbeProgress {
    stage: Option<String>,
}

/// What a probe still running is doing right now, polled by the import page.
pub async fn show(Params(token): Params<String>) -> laravel::Result<Json<ProbeProgress>> {
    let stage = downloader::stage(&token).await?;

    Ok(Json(ProbeProgress { stage }))
}
