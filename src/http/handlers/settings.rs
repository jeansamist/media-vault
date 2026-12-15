use laravel::inertia::{self, Page, props};

use crate::config::vault::Vault;
use crate::models::Media;

pub async fn edit() -> laravel::Result<Page> {
    let config = laravel::config().section::<Vault>().clone();
    let everything = Media::query().filter(Media::trashed_at.is_null()).get().await?;

    Ok(inertia::render(
        "Settings",
        props! {
            downloader_url => config.downloader_url,
            tagging_enabled => config.tagging,
            stats => serde_json::json!({
                "items": everything.len(),
                "bytes": everything.iter().map(|item| item.size).sum::<u64>(),
            }),
        },
    ))
}
