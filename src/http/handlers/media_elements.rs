use laravel::model::update;
use laravel::prelude::*;

use crate::jobs::GenerateMediaElements;
use crate::models::{Analysis, Media};

pub async fn store(mut media: Media) -> laravel::Result<Redirect> {
    laravel::abort_unless(media.is_ready() && !media.is_trashed(), 404)?;
    if tokio::fs::metadata(media.staging_path()).await.is_err() {
        return Ok(Redirect::back().with(
            "status",
            "The temporary source is no longer available. Upload this video again to rebuild its previews.",
        ));
    }

    update!(media {
        analysis: Analysis::Pending,
        error: None::<String>,
    })
    .await?;
    GenerateMediaElements { media }.dispatch().await?;

    Ok(Redirect::back().with("status", "Preview generation queued."))
}
