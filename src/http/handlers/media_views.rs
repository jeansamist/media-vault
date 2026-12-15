use laravel::model::create;
use laravel::prelude::*;

use crate::models::{Media, MediaView};

#[laravel::input]
#[validate(authenticated)]
pub struct NewView {
    #[validate(min_value(0.0), max_value(86_400.0))]
    pub seconds: f64,
    pub duration: Option<f64>,
    #[serde(default)]
    pub skipped: bool,
    #[validate(one_of("player", "feed"))]
    pub surface: Option<String>,
}

/// Records how long the owner looked at something, which teaches the recommender.
pub async fn store(media: Media, Valid(view): Valid<NewView>) -> laravel::Result<StatusCode> {
    create!(MediaView {
        media_id: media.id,
        seconds: view.seconds,
        duration: view.duration.or(media.duration),
        skipped: view.skipped,
        surface: view.surface.unwrap_or_else(|| "player".to_owned()),
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
