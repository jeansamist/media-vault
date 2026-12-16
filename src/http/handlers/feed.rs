use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::models::{Folder, Media, MediaKind, MediaView};
use crate::services::recommender::Catalog;
use crate::support::keyring;

/// Items per batch: enough to scroll a while between requests.
const BATCH: usize = 12;

#[laravel::query]
pub struct FeedQuery {
    pub kind: Option<MediaKind>,
    /// Comma-separated IDs already shown in this scroll.
    #[default]
    pub exclude: String,
}

/// The vertical feed: one full-screen item at a time, picked by the recommender.
pub async fn index(session: Session, Query(query): Query<FeedQuery>) -> laravel::Result<Page> {
    let items = batch(&session, &query).await?;

    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    Ok(inertia::render("Feed", props! { items, folders, kind => query.kind }))
}

/// The next items as the owner scrolls.
pub async fn more(session: Session, Query(query): Query<FeedQuery>) -> laravel::Result<Json<Vec<Media>>> {
    Ok(Json(batch(&session, &query).await?))
}

async fn batch(session: &Session, query: &FeedQuery) -> laravel::Result<Vec<Media>> {
    let secret = keyring::current(session).or_abort(401)?;
    let catalog = Catalog::load(&secret).await?;
    let since = laravel::now().minus(90.days()).timestamp();
    let views = MediaView::query().filter(MediaView::created_at.gt(since)).get().await?;

    let kinds: Vec<MediaKind> = query.kind.into_iter().collect();
    let exclude: Vec<u64> = query
        .exclude
        .split(',')
        .filter_map(|id| id.trim().parse().ok())
        .take(2000)
        .collect();

    Ok(catalog.feed(&views, &kinds, &exclude, BATCH))
}
