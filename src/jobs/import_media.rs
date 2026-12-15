use laravel::model::update;
use laravel::prelude::*;
use laravel::queue::{Queueable, job};
use laravel::stream::TryStreamExt;
use tokio::io::AsyncWriteExt;

use crate::jobs::GenerateMediaElements;
use crate::models::{Media, MediaKind, MediaStatus, User};
use crate::services::downloader::{self, DownloaderUnavailable};
use crate::services::ingest::{self, mime_for_extension};

/// Follows a download on the video downloader's server, then pulls the finished file into the
/// vault and encrypts it. The vault's public key is enough to seal it, so this runs without the
/// password.
#[derive(Queueable)]
pub struct ImportMedia {
    pub media: Media,
}

#[job(name = "media.import", queue = "imports", timeout = 6.hours())]
impl ImportMedia {
    async fn handle(self) -> laravel::Result<()> {
        let media = self.media;
        if media.status != MediaStatus::Importing {
            return Ok(());
        }

        if let Err(error) = import(&media).await {
            tracing::warn!(media = media.id, %error, "import failed");
            media.remove_files().await;
            // The downloader's plain copy must not outlive a failed import either.
            if let Some(remote_id) = media.remote_id {
                let _ = downloader::forget(remote_id).await;
            }

            let message = match error.downcast_ref::<DownloaderUnavailable>() {
                Some(unavailable) => unavailable.0.clone(),
                None => error.to_string().chars().take(300).collect(),
            };
            update!(Media::query().filter(Media::id.eq(media.id)) {
                status: MediaStatus::Failed,
                error: Some(message),
            })
            .await?;
        }

        Ok(())
    }
}

async fn import(media: &Media) -> laravel::Result<()> {
    let remote_id = media.remote_id.or_abort(404)?;
    let remote = follow(media.id, remote_id).await?;

    let Some(owner) = User::owner().await? else {
        return Err(laravel::Error::msg("The vault has no owner yet."));
    };

    let staging = media.staging_path();
    ingest::private_dir(staging.parent().expect("staging directory")).await?;
    let size = fetch(remote_id, &staging).await?;

    let extension = remote
        .file_name
        .as_deref()
        .and_then(|name| name.rsplit_once('.'))
        .map(|(_, extension)| extension.to_owned())
        .or(remote.format_ext.clone())
        .unwrap_or_else(|| "mp4".to_owned());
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
    let file_name = remote
        .file_name
        .clone()
        .unwrap_or_else(|| format!("{}.{extension}", current.title));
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
        let _ = downloader::forget(remote_id).await;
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
        let _ = downloader::forget(remote_id).await;
        return Ok(());
    }

    // The vault has its own encrypted copy now...
    if let Err(error) = downloader::forget(remote_id).await {
        tracing::info!(%error, "couldn't remove the finished download from the downloader");
    }

    // The staging copy now belongs to element generation and analysis, which deletes it when done...
    current.status = MediaStatus::Ready;
    GenerateMediaElements { media: current }.dispatch().await?;

    Ok(())
}

/// Polls the downloader until the file is ready, mirroring its progress onto the media.
async fn follow(media_id: u64, remote_id: u64) -> laravel::Result<downloader::RemoteDownload> {
    loop {
        let remote = downloader::status(remote_id).await?;

        match remote.status.as_str() {
            "completed" => return Ok(remote),
            "failed" => {
                return Err(DownloaderUnavailable(
                    remote
                        .error
                        .unwrap_or_else(|| "The downloader couldn't fetch this video.".into()),
                )
                .into());
            }
            _ => {
                let rows = update!(Media::query().filter(Media::id.eq(media_id)) {
                    progress_bytes: remote.downloaded_bytes,
                    progress_total: remote.total_bytes,
                })
                .await?;
                if rows == 0 {
                    let _ = downloader::forget(remote_id).await;
                    return Err(laravel::Error::msg("The import was cancelled."));
                }
            }
        }

        laravel::task::sleep(1500.milliseconds()).await;
    }
}

async fn fetch(remote_id: u64, destination: &std::path::Path) -> laravel::Result<u64> {
    let mut chunks = downloader::file(remote_id).await?.chunks();
    let mut file = tokio::io::BufWriter::with_capacity(4 << 20, tokio::fs::File::create(destination).await?);
    let mut size = 0u64;

    while let Some(chunk) = chunks.try_next().await? {
        file.write_all(&chunk).await?;
        size += chunk.len() as u64;
    }
    file.flush().await?;

    Ok(size)
}
