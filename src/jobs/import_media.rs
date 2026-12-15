use laravel::model::update;
use laravel::prelude::*;
use laravel::queue::{Queueable, job};
use std::sync::atomic::Ordering;

use crate::jobs::GenerateMediaElements;
use crate::models::{Media, MediaKind, MediaStatus, User};
use crate::services::downloader;
use crate::services::extractor::MediaFormat;
use crate::services::ingest::{self, mime_for_extension};
use crate::services::transfer::Progress;

/// Downloads the chosen format of a link straight into the vault's private staging area, then
/// encrypts it. The vault's public key is enough to seal it, so this runs without the password.
#[derive(Queueable)]
pub struct ImportMedia {
    pub media: Media,
    pub format: MediaFormat,
}

#[job(name = "media.import", queue = "imports", timeout = 6.hours())]
impl ImportMedia {
    async fn handle(self) -> laravel::Result<()> {
        let media = self.media;
        if media.status != MediaStatus::Importing {
            return Ok(());
        }

        let result = import(&media, &self.format).await;
        // The plain download never outlives the import, whatever happened.
        let _ = tokio::fs::remove_dir_all(work_dir(&media)).await;

        if let Err(error) = result {
            tracing::warn!(media = media.id, %error, "import failed");
            media.remove_files().await;

            let message = downloader::failure_message(&error);
            update!(Media::query().filter(Media::id.eq(media.id)) {
                status: MediaStatus::Failed,
                error: Some(message),
            })
            .await?;
        }

        Ok(())
    }
}

/// Where the plain download is assembled, beside the staging file and just as private.
fn work_dir(media: &Media) -> std::path::PathBuf {
    let staging = media.staging_path();
    staging.with_file_name(format!("import-{}", media.id))
}

async fn import(media: &Media, format: &MediaFormat) -> laravel::Result<()> {
    let Some(owner) = User::owner().await? else {
        return Err(laravel::Error::msg("The vault has no owner yet."));
    };
    let page_url = media.source_url.clone().or_abort(404)?;

    let staging = media.staging_path();
    ingest::private_dir(staging.parent().expect("staging directory")).await?;
    let work = work_dir(media);
    ingest::private_dir(&work).await?;

    let progress = Progress::default();
    let (path, size) = laravel::task::select! {
        result = downloader::fetch(&page_url, format, &work, &progress) => result?,
        Err(error) = report(media.id, &progress) => return Err(error),
    };
    tokio::fs::rename(&path, &staging).await?;

    let extension = path
        .extension()
        .map(|extension| extension.to_string_lossy().into_owned())
        .unwrap_or_else(|| format.ext.clone());
    let mime = mime_for_extension(&extension);
    let kind = match MediaKind::from_mime(mime) {
        MediaKind::File => MediaKind::Video,
        kind => kind,
    };

    update!(Media::query().filter(Media::id.eq(media.id)) {
        status: MediaStatus::Processing,
        kind: kind,
        mime: mime,
        progress_bytes: 0,
        progress_total: Some(size),
    })
    .await?;

    let mut current = Media::query()
        .filter(Media::id.eq(media.id))
        .first()
        .await?
        .or_abort(404)?;
    let file_name = format!("{}.{extension}", current.title);
    update!(current { file_name: file_name }).await?;

    let sealed = ingest::seal(&current, &staging, &owner.public_key).await;
    if let Err(error) = sealed {
        let _ = tokio::fs::remove_file(&staging).await;
        return Err(error);
    }
    let sealed = sealed?;
    if let Some(existing) = ingest::duplicate_of(&sealed.fingerprint).await? {
        let _ = tokio::fs::remove_file(&staging).await;
        current.remove_files().await;
        update!(Media::query().filter(Media::id.eq(media.id)) {
            status: MediaStatus::Failed,
            error: Some(format!("Already in your vault as “{}”.", existing.title)),
        })
        .await?;
        return Ok(());
    }

    let rows = update!(Media::query().filter(Media::id.eq(media.id)) {
        status: MediaStatus::Ready,
        size: sealed.size,
        sealed_key: Some(sealed.sealed_key),
        content_hash: Some(sealed.fingerprint),
        error: None::<String>,
    })
    .await?;

    // Deleted while importing...
    if rows == 0 {
        current.remove_files().await;
        return Ok(());
    }

    // The staging copy now belongs to element generation and analysis, which deletes it when done...
    current.status = MediaStatus::Ready;
    GenerateMediaElements { media: current }.dispatch().await?;

    Ok(())
}

/// Mirrors the download's progress onto the media a few times a second. Deleting the media
/// while it downloads cancels the import.
async fn report(media_id: u64, progress: &Progress) -> laravel::Result<()> {
    loop {
        laravel::task::sleep(750.milliseconds()).await;
        let downloaded = progress.downloaded.load(Ordering::Relaxed);
        let total = progress.total.load(Ordering::Relaxed);

        let rows = update!(Media::query().filter(Media::id.eq(media_id)) {
            progress_bytes: downloaded,
            progress_total: (total > 0).then_some(total.max(downloaded)),
        })
        .await?;
        if rows == 0 {
            return Err(laravel::Error::msg("The import was cancelled."));
        }
    }
}
