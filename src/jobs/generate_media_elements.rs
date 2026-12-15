use laravel::model::update;
use laravel::queue::{Queueable, job};

use crate::jobs::AnalyzeMedia;
use crate::models::{Analysis, Media, User};
use crate::services::ingest;

/// Generates encrypted thumbnails and previews before the slower tagging pass. The thumbnail
/// is saved first, so the media shows in the library while the previews are still being cut.
#[derive(Queueable)]
pub struct GenerateMediaElements {
    pub media: Media,
}

#[job(name = "media.elements", queue = "elements", timeout = 30.minutes(), tries = 3)]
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

        let mut media = media;
        if media.thumbnail_key.is_none() {
            match ingest::cover(&media, &media.staging_path(), &owner.public_key).await {
                Ok(cover) => {
                    let made = cover.thumbnail_key.is_some();
                    update!(media {
                        duration: cover.duration,
                        width: cover.width,
                        height: cover.height,
                        thumbnail_key: cover.thumbnail_key,
                        thumbnail_at: made.then(|| laravel::now().timestamp()),
                    })
                    .await?;
                }
                Err(error) => return fail(&media, error).await,
            }
        }

        match ingest::analyze(&media, &media.staging_path(), &owner.public_key, false).await {
            Ok(elements) => {
                let Some(mut current) = Media::query().filter(Media::id.eq(media.id)).first().await? else {
                    return Ok(());
                };
                let made = elements.preview_key.is_some() && elements.storyboard_key.is_some();
                update!(current {
                    duration: elements.duration.or(current.duration),
                    width: elements.width.or(current.width),
                    height: elements.height.or(current.height),
                    thumbnail_key: elements.thumbnail_key,
                    preview_key: elements.preview_key,
                    storyboard_key: elements.storyboard_key,
                    elements_at: made.then(|| laravel::now().timestamp()).or(current.elements_at.clone()),
                })
                .await?;
                AnalyzeMedia { media: current }.dispatch().await?;
            }
            Err(error) => return fail(&media, error).await,
        }

        Ok(())
    }
}

async fn fail(media: &Media, error: laravel::Error) -> laravel::Result<()> {
    tracing::warn!(media = media.id, %error, "media element generation failed");
    update!(Media::query().filter(Media::id.eq(media.id)) {
        analysis: Analysis::Failed,
        error: Some(error.to_string()),
    })
    .await?;
    Ok(())
}
