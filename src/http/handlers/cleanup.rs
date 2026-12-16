use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::{Folder, KeptItem, Media, MediaKind, MediaStatus};
use crate::services::recommender::Catalog;
use crate::support::keyring;

/// CLIP cosine above which two items are treated as the same shot.
const SAME_LOOK: f32 = 0.95;

/// One review screen of things worth clearing out: what the owner always skips, what looks
/// broken, and near-duplicates.
pub async fn index(session: Session) -> laravel::Result<Page> {
    let secret = keyring::current(&session).or_abort(401)?;
    let kept = kept().await?;

    // Opened at least twice, and every time scrolled past or left within the first tenth...
    let mut skipped_stats: HashMap<u64, (i64, i64)> = HashMap::new();
    for row in db::query!(
        "SELECT media_id, COUNT(*) AS views, SUM(skipped) AS skips,
                SUM(CASE WHEN duration > 0 AND seconds >= duration * 0.1 THEN 1 ELSE 0 END) AS watched
         FROM media_views GROUP BY media_id HAVING views >= 2"
    )
    .select()
    .await?
    {
        let (id, views, skips, watched): (i64, i64, i64, i64) = (
            row.try_get("media_id")?,
            row.try_get("views")?,
            row.try_get("skips")?,
            row.try_get("watched")?,
        );
        if watched == 0 && !kept.contains(&(id as u64, "skipped")) {
            skipped_stats.insert(id as u64, (views, skips));
        }
    }
    let ids: Vec<u64> = skipped_stats.keys().copied().collect();
    let mut skipped: Vec<serde_json::Value> = Media::query()
        .filter(Media::id.is_in(&ids))
        .filter(Media::trashed_at.is_null())
        .get()
        .await?
        .into_iter()
        .map(|media| {
            let (views, skips) = skipped_stats[&media.id];
            json!({ "media": media, "views": views, "skips": skips })
        })
        .collect();
    skipped.sort_by_key(|entry| std::cmp::Reverse(entry["views"].as_i64().unwrap_or(0)));

    let day_ago = laravel::now().minus(1.days()).timestamp();
    let broken: Vec<serde_json::Value> = Media::query()
        .filter(Media::trashed_at.is_null())
        .order_by(Media::id.desc())
        .get()
        .await?
        .into_iter()
        .filter_map(|media| {
            let reason = why_broken(&media, &day_ago)?;
            (!kept.contains(&(media.id, "broken"))).then(|| json!({ "media": media, "reason": reason }))
        })
        .collect();

    let duplicates: Vec<Vec<Media>> = Catalog::load(&secret)
        .await?
        .duplicates(SAME_LOOK)
        .into_iter()
        .filter(|group| group.iter().any(|media| !kept.contains(&(media.id, "duplicate"))))
        .collect();

    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    Ok(inertia::render(
        "Clean/Index",
        props! { skipped, broken, duplicates, folders },
    ))
}

fn why_broken(media: &Media, day_ago: &laravel::time::Timestamp) -> Option<&'static str> {
    match media.status {
        MediaStatus::Failed => Some("The import or encryption failed."),
        MediaStatus::Importing | MediaStatus::Processing if media.updated_at < *day_ago => {
            Some("Stuck importing for over a day.")
        }
        MediaStatus::Ready if media.size == 0 => Some("The file is empty."),
        MediaStatus::Ready if media.sealed_key.is_none() => Some("The file can't be opened."),
        MediaStatus::Ready if media.kind == MediaKind::Video && media.duration.is_none_or(|length| length < 1.0) => {
            Some("The video has no length; it likely won't play.")
        }
        MediaStatus::Ready if matches!(media.analysis, crate::models::Analysis::Failed) => {
            Some("The vault couldn't read it to make a thumbnail.")
        }
        _ => None,
    }
}

async fn kept() -> laravel::Result<HashSet<(u64, &'static str)>> {
    Ok(KeptItem::query()
        .get()
        .await?
        .into_iter()
        .filter_map(|kept| {
            let reason = match kept.reason.as_str() {
                "skipped" => "skipped",
                "broken" => "broken",
                "duplicate" => "duplicate",
                _ => return None,
            };
            Some((kept.media_id, reason))
        })
        .collect())
}
