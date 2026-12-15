use std::collections::HashMap;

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

    let everything = Media::query().filter(Media::trashed_at.is_null()).get().await?;
    let all_folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    let mut folder_counts: HashMap<u64, u64> = HashMap::new();
    let mut tag_counts: HashMap<&str, u64> = HashMap::new();
    for item in &everything {
        if let Some(id) = item.folder_id {
            *folder_counts.entry(id).or_default() += 1;
        }
        for tag in item.tags.iter() {
            *tag_counts.entry(tag.as_str()).or_default() += 1;
        }
    }
    let mut tags: Vec<(&str, u64)> = tag_counts.into_iter().collect();
    tags.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));
    tags.truncate(30);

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
            total => everything.len(),
            used => everything.iter().map(|item| item.size).sum::<u64>(),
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
