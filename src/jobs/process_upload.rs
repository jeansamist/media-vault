use laravel::model::update;
use laravel::queue::{Queueable, job};

use crate::jobs::GenerateMediaElements;
use crate::models::{Analysis, Media, MediaStatus};
use crate::services::ingest;

#[derive(Queueable)]
pub struct ProcessUpload {
    pub media: Media,
    pub public_key: String,
}

#[job(name = "media.upload", queue = "uploads", timeout = 30.minutes(), tries = 1)]
impl ProcessUpload {
    async fn handle(self) -> laravel::Result<()> {
        let media = self.media;
        let staging = media.staging_path();
        let result = process(&media, &self.public_key).await;
        if let Err(error) = result {
            tracing::warn!(media = media.id, %error, "upload processing failed");
            let _ = tokio::fs::remove_file(&staging).await;
            update!(Media::query().filter(Media::id.eq(media.id)) {
                status: MediaStatus::Failed,
                analysis: Analysis::Failed,
            })
            .await?;
        }
        Ok(())
    }
}

async fn process(media: &Media, public_key: &str) -> laravel::Result<()> {
    let staging = media.staging_path();
    let sealed = ingest::seal(media, &staging, public_key).await?;
    if ingest::duplicate_of(&sealed.fingerprint).await?.is_some() {
        let _ = tokio::fs::remove_file(&staging).await;
        media.remove_files().await;
        media.clone().delete().await?;
        return Ok(());
    }

    let mut current = media.clone();
    update!(current {
        status: MediaStatus::Ready,
        size: sealed.size,
        sealed_key: Some(sealed.sealed_key),
        content_hash: Some(sealed.fingerprint),
    })
    .await?;
    GenerateMediaElements { media: current }.dispatch().await?;
    Ok(())
}
