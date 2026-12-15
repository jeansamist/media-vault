use std::collections::HashMap;

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::{Folder, Media, MediaKind};

const PAGE_SIZE: u64 = 60;

#[laravel::query]
pub struct Filters {
    pub folder: Option<u64>,
    pub kind: Option<MediaKind>,
    pub tag: Option<String>,
    #[default]
    pub q: String,
}

#[laravel::query]
pub struct MoreFilters {
    pub folder: Option<u64>,
    pub kind: Option<MediaKind>,
    pub tag: Option<String>,
    #[default]
    pub q: String,
    pub cursor: Option<u64>,
}

#[derive(serde::Serialize)]
pub struct MediaPage {
    pub media: Vec<Media>,
    pub has_more: bool,
}

/// The library. Inside a folder it shows that folder's subfolders and media; at the top it
/// shows the top-level folders and everything recent. Filters and search look everywhere.
#[laravel::auth::page(home)]
pub async fn index(Query(filters): Query<Filters>) -> laravel::Result<Page> {
    let folder = match filters.folder {
        Some(id) => Some(Folder::find(id).await?.or_abort(404)?),
        None => None,
    };
    let tag = filters.tag.as_deref().map(str::trim).filter(|tag| !tag.is_empty());
    let q = filters.q.trim();
    let searching = filters.kind.is_some() || tag.is_some() || !q.is_empty();

    let mut media = page(
        Filters {
            folder: filters.folder,
            kind: filters.kind,
            tag: tag.map(str::to_owned),
            q: q.to_owned(),
        },
        None,
    )
    .await?;
    let has_more = media.len() > PAGE_SIZE as usize;
    if has_more {
        media.pop();
    }

    // Counted by the database, so the page never loads the whole library...
    let all_folders = Folder::query().order_by(Folder::name.asc()).get().await?;
    let (total, used): (i64, i64) = {
        let row =
            db::query!("SELECT COUNT(*) AS total, COALESCE(SUM(size), 0) AS used FROM media WHERE trashed_at IS NULL")
                .select_one()
                .await?;
        match row {
            Some(row) => (row.try_get("total")?, row.try_get("used")?),
            None => (0, 0),
        }
    };
    let mut folder_counts: HashMap<u64, u64> = HashMap::new();
    for row in db::query!(
        "SELECT folder_id, COUNT(*) AS count FROM media WHERE trashed_at IS NULL AND folder_id IS NOT NULL GROUP BY folder_id"
    )
    .select()
    .await?
    {
        let (id, count): (i64, i64) = (row.try_get("folder_id")?, row.try_get("count")?);
        folder_counts.insert(id as u64, count as u64);
    }
    let mut tags: Vec<(String, u64)> = Vec::new();
    for row in db::query!(
        "SELECT tag.value AS name, COUNT(*) AS count FROM media, json_each(media.tags) AS tag
         WHERE media.trashed_at IS NULL GROUP BY tag.value ORDER BY count DESC, name ASC LIMIT 30"
    )
    .select()
    .await?
    {
        let (name, count): (String, i64) = (row.try_get("name")?, row.try_get("count")?);
        tags.push((name, count as u64));
    }

    let parent = folder.as_ref().map(|folder| folder.id);
    let subfolders: Vec<serde_json::Value> = all_folders
        .iter()
        .filter(|candidate| candidate.parent_id == parent)
        .map(|candidate| {
            json!({
                "id": candidate.id,
                "name": candidate.name,
                "site": candidate.site,
                "count": folder_counts.get(&candidate.id).copied().unwrap_or(0),
                "folders": all_folders.iter().filter(|child| child.parent_id == Some(candidate.id)).count(),
            })
        })
        .collect();

    let trail = match &folder {
        Some(folder) => folder.trail().await?,
        None => Vec::new(),
    };

    Ok(inertia::render(
        "Library/Index",
        props! {
            media,
            has_more,
            folder,
            trail,
            subfolders => if searching { Vec::new() } else { subfolders },
            folders => all_folders,
            tags => tags.into_iter().map(|(name, count)| json!({ "name": name, "count": count })).collect::<Vec<_>>(),
            filters => json!({ "folder": filters.folder, "kind": filters.kind, "tag": tag, "q": q }),
            total => total,
            used => used,
        },
    ))
}

pub async fn more(Query(filters): Query<MoreFilters>) -> laravel::Result<Json<MediaPage>> {
    let mut media = page(
        Filters {
            folder: filters.folder,
            kind: filters.kind,
            tag: filters.tag,
            q: filters.q,
        },
        filters.cursor,
    )
    .await?;
    let has_more = media.len() > PAGE_SIZE as usize;
    if has_more {
        media.pop();
    }
    Ok(Json(MediaPage { media, has_more }))
}

async fn page(filters: Filters, cursor: Option<u64>) -> laravel::Result<Vec<Media>> {
    let tag = filters.tag.as_deref().map(str::trim).filter(|tag| !tag.is_empty());
    let q = filters.q.trim();
    let mut query = Media::query()
        .filter(Media::trashed_at.is_null())
        .order_by(Media::id.desc())
        .limit(PAGE_SIZE + 1);
    if let Some(folder) = filters.folder {
        query = query.filter(Media::folder_id.eq(folder));
    }
    if let Some(kind) = filters.kind {
        query = query.filter(Media::kind.eq(kind));
    }
    if let Some(tag) = tag {
        query = query.filter(Media::tags.json_contains(tag));
    }
    if !q.is_empty() {
        query = query.filter(Media::title.contains(q));
    }
    if let Some(cursor) = cursor {
        query = query.filter(Media::id.lt(cursor));
    }
    query.get().await
}
