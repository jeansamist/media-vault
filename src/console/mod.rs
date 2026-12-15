mod inspire;
mod sweep;

use laravel::http::client;
use laravel::model::update;
use laravel::prelude::*;
use laravel::schedule::{self, Schedule};

use crate::jobs::CheckSource;
use crate::models::{Media, RunStatus, Source};

pub use sweep::sweep_storage;

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule
        .call(check_sources)
        .name("check-sources")
        .hourly()
        .without_overlapping();
    schedule
        .call(sweep_storage)
        .name("sweep-storage")
        .hourly()
        .without_overlapping();
    schedule
        .call(purge_trash)
        .name("purge-trash")
        .daily()
        .without_overlapping();
}

/// Permanently removes media that has spent 30 days in the trash.
pub async fn purge_trash() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(30.days()).timestamp();
    let expired = Media::query().filter(Media::trashed_at.lt(cutoff)).get().await?;

    for media in expired {
        media.remove_files().await;
        media.delete().await?;
    }

    Ok(())
}

/// Queues a check of every watched website, but only when the internet is reachable.
pub async fn check_sources() -> laravel::Result<()> {
    if !online().await {
        tracing::info!("offline: skipping this hour's website checks");
        return Ok(());
    }

    let sources = Source::query()
        .filter(Source::active.eq(true))
        .filter(Source::status.ne(RunStatus::Running))
        .filter(Source::status.ne(RunStatus::Queued))
        .get()
        .await?;

    for source in sources {
        update!(Source::query().filter(Source::id.eq(source.id)) { status: RunStatus::Queued }).await?;
        CheckSource { source }.dispatch().await?;
    }

    Ok(())
}

async fn online() -> bool {
    for probe in [
        "https://www.google.com/generate_204",
        "https://cloudflare.com/cdn-cgi/trace",
    ] {
        if let Ok(response) = client::get(probe).timeout(5.seconds()).await
            && response.status().as_u16() < 500
        {
            return true;
        }
    }
    false
}
