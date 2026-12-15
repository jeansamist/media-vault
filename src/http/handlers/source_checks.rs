use laravel::model::update;
use laravel::prelude::*;

use crate::jobs::CheckSource;
use crate::models::{RunStatus, Source};

/// Checks a watched website now, instead of waiting for the hour.
pub async fn store(source: Source) -> laravel::Result<Redirect> {
    laravel::abort_if(matches!(source.status, RunStatus::Queued | RunStatus::Running), 409)?;

    let mut source = source;
    update!(source {
        status: RunStatus::Queued
    })
    .await?;
    CheckSource { source }.dispatch().await?;

    Ok(Redirect::back().with("status", "Checking now."))
}
