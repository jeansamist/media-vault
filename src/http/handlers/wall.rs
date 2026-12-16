use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::{Folder, Media, MediaKind, MediaStatus};

/// How many videos the wall can cycle through before asking for more.
const POOL: u64 = 600;

#[laravel::query]
pub struct WallQuery {
    pub folder: Option<u64>,
    pub tag: Option<String>,
}

/// The mosaic wall: many muted videos playing at once, for skimming a folder fast.
pub async fn index(Query(query): Query<WallQuery>) -> laravel::Result<Page> {
    let tag = query.tag.as_deref().map(str::trim).filter(|tag| !tag.is_empty());
    let mut videos = Media::query()
        .filter(Media::trashed_at.is_null())
        .filter(Media::kind.eq(MediaKind::Video))
        .filter(Media::status.eq(MediaStatus::Ready))
        .order_by(Media::id.desc())
        .limit(POOL);
    if let Some(folder) = query.folder {
        videos = videos.filter(Media::folder_id.eq(folder));
    }
    if let Some(tag) = tag {
        videos = videos.filter(Media::tags.json_contains(tag));
    }
    let media = videos.get().await?;
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    Ok(inertia::render(
        "Wall",
        props! {
            media,
            folders,
            filters => json!({ "folder": query.folder, "tag": tag }),
        },
    ))
}
