use laravel::model::update;
use laravel::queue::{Queueable, job};

use crate::jobs::AnalyzeMedia;
use crate::models::{Analysis, Media, User};
use crate::services::ingest;

/// Generates encrypted thumbnails and previews before the slower tagging pass.
#[derive(Queueable)]
pub struct GenerateMediaElements {
    pub media: Media,
}

#[job(name = "media.elements", timeout = 30.minutes(), tries = 3)]
impl GenerateMediaElements {
    async fn handle(self) -> laravel::Result<()> {
        let media = self.media;
        let Some(owner) = User::owner().await? else {
            return Ok(());
        };
        let rows = update!(Media::query().filter(Media::id.eq(media.id)) {
            analysis: Analysis::Running,
            error: None::<String>,
        })
        .await?;
        if rows == 0 {
            return Ok(());
        }

        match ingest::analyze(&media, &media.staging_path(), &owner.public_key, false).await {
            Ok(elements) => {
                let Some(mut current) = Media::query().filter(Media::id.eq(media.id)).first().await? else {
                    return Ok(());
                };
                update!(current {
                    duration: elements.duration,
                    width: elements.width,
                    height: elements.height,
                    thumbnail_key: elements.thumbnail_key,
                    preview_key: elements.preview_key,
                    storyboard_key: elements.storyboard_key,
                })
                .await?;
                AnalyzeMedia { media: current }.dispatch().await?;
            }
            Err(error) => {
                tracing::warn!(media = media.id, %error, "media element generation failed");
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
