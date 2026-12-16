use std::collections::HashMap;

use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use serde_json::json;

use crate::models::{Folder, Media, Moment};

#[laravel::input]
#[validate(authenticated)]
pub struct NewMoment {
    #[validate(min_value(0.0), max_value(86_400.0))]
    pub start_time: f64,
    #[validate(min_value(0.0), max_value(86_400.0))]
    pub end_time: f64,
    #[serde(default)]
    #[validate(max_length(200))]
    pub title: String,
}

/// Every saved loop, newest first, with the video it comes from.
pub async fn index() -> laravel::Result<Page> {
    let moments = Moment::query().order_by(Moment::id.desc()).get().await?;
    let ids: Vec<u64> = moments.iter().map(|moment| moment.media_id).collect();
    let media: HashMap<u64, Media> = Media::query()
        .filter(Media::id.is_in(&ids))
        .filter(Media::trashed_at.is_null())
        .get()
        .await?
        .into_iter()
        .map(|media| (media.id, media))
        .collect();
    let moments: Vec<serde_json::Value> = moments
        .into_iter()
        .filter_map(|moment| {
            let media = media.get(&moment.media_id)?;
            Some(json!({ "moment": moment, "media": media }))
        })
        .collect();
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    Ok(inertia::render("Moments/Index", props! { moments, folders }))
}

pub async fn store(media: Media, Valid(form): Valid<NewMoment>) -> laravel::Result<Redirect> {
    laravel::abort_unless(!media.is_trashed(), 404)?;
    let (start, end) = (form.start_time.min(form.end_time), form.start_time.max(form.end_time));
    if end - start < 0.5 {
        return Ok(Redirect::back().with("status", "A moment needs at least half a second."));
    }
    create!(Moment {
        media_id: media.id,
        start_time: start,
        end_time: end,
        title: form.title.trim(),
    })
    .await?;

    Ok(Redirect::back().with("status", "Moment saved."))
}

pub async fn destroy(moment: Moment) -> laravel::Result<Redirect> {
    moment.delete().await?;
    Ok(Redirect::back().with("status", "Moment removed."))
}
