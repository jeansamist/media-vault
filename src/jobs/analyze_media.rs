use laravel::db::Json;
use laravel::model::update;
use laravel::queue::{Queueable, job};

use crate::models::{Analysis, Media, User, clean_tags};
use crate::services::ingest;

/// Reads a new file's metadata, cuts its thumbnail and tags it, from the plain staging copy
/// that it then deletes. The media is already encrypted and playable while this runs.
#[derive(Queueable)]
pub struct AnalyzeMedia {
    pub media: Media,
}

#[job(name = "media.analyze", timeout = 30.minutes(), tries = 3)]
impl AnalyzeMedia {
    async fn handle(self) -> laravel::Result<()> {
        let media = self.media;
        let staging = media.staging_path();

        match analyze(&media).await {
            Ok(()) => {
                let _ = tokio::fs::remove_file(&staging).await;
            }
            Err(error) => {
                tracing::warn!(media = media.id, %error, "analysis failed; source retained for retry");
                update!(Media::query().filter(Media::id.eq(media.id)) {
                    analysis: Analysis::Failed,
                    error: Some(error.to_string()),
                })
                .await?;
            }
        }

        Ok(())
    }
}

async fn analyze(media: &Media) -> laravel::Result<()> {
    let Some(owner) = User::owner().await? else {
        return Ok(());
    };
    let rows = update!(Media::query().filter(Media::id.eq(media.id)) { analysis: Analysis::Running }).await?;
    if rows == 0 {
        return Ok(());
    }

    let analysis = ingest::analyze(media, &media.staging_path(), &owner.public_key, true).await?;

    // Re-read, so tags the owner typed meanwhile aren't lost...
    let Some(mut current) = Media::query().filter(Media::id.eq(media.id)).first().await? else {
        let _ = tokio::fs::remove_file(media.thumbnail_path()).await;
        return Ok(());
    };
    // Tags come from the page the media was found on. The model only fills in when there was
    // no page, like a file uploaded from the computer...
    let tags = if current.tags.is_empty() {
        clean_tags(&analysis.tags)
    } else {
        current.tags.to_vec()
    };

    update!(current {
        duration: analysis.duration,
        width: analysis.width,
        height: analysis.height,
        thumbnail_key: analysis.thumbnail_key,
        preview_key: analysis.preview_key,
        storyboard_key: analysis.storyboard_key,
        vector_key: analysis.vector_key,
        tags: Json(tags),
        analysis: Analysis::Done,
    })
    .await?;

    Ok(())
}
