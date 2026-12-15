use laravel::model::{create, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum RunStatus {
    Idle,
    Queued,
    Running,
    Done,
    Failed,
}

/// Pulling the posts and reels of an Instagram profile, or one post or reel.
#[model]
pub struct InstagramImport {
    pub id: u64,
    pub url: String,
    #[default]
    pub status: RunStatus,
    #[default]
    pub found: u32,
    #[default]
    pub imported: u32,
    pub folder_id: Option<u64>,
    pub error: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// A website the vault checks every hour for new pictures and videos.
#[model]
pub struct Source {
    pub id: u64,
    pub url: String,
    pub name: String,
    pub folder_id: Option<u64>,
    #[default]
    pub active: bool,
    #[default]
    pub max_pages: u32,
    #[default]
    pub status: RunStatus,
    pub last_checked_at: Option<Timestamp>,
    #[default]
    pub last_found: u32,
    pub last_error: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// A media URL that has been imported already, or decided against.
#[model]
pub struct SeenItem {
    pub id: u64,
    pub source_id: Option<u64>,
    pub url_hash: String,
    pub url: String,
    pub media_id: Option<u64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl SeenItem {
    pub fn hash(url: &str) -> String {
        let normalized = url.trim().trim_end_matches('/').to_lowercase();
        Sha256::digest(normalized.as_bytes())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }

    pub async fn seen(url: &str) -> laravel::Result<bool> {
        Ok(SeenItem::query()
            .filter(SeenItem::url_hash.eq(Self::hash(url)))
            .first()
            .await?
            .is_some())
    }

    /// Marks `url` as handled. Returns false if it already was.
    pub async fn remember(url: &str, source_id: Option<u64>, media_id: Option<u64>) -> laravel::Result<bool> {
        if Self::seen(url).await? {
            return Ok(false);
        }
        create!(SeenItem {
            source_id: source_id,
            url_hash: Self::hash(url),
            url: url,
            media_id: media_id
        })
        .await?;
        Ok(true)
    }
}
