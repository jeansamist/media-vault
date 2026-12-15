use std::path::PathBuf;

use laravel::db::Json;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::config::vault::Vault;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum MediaKind {
    Video,
    Image,
    Audio,
    Document,
    File,
}

impl MediaKind {
    pub fn from_mime(mime: &str) -> Self {
        match mime.split('/').next() {
            Some("video") => Self::Video,
            Some("image") => Self::Image,
            Some("audio") => Self::Audio,
            _ if mime == "application/pdf" || mime.starts_with("text/") => Self::Document,
            _ => Self::File,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum MediaStatus {
    /// Waiting on the video downloader.
    Importing,
    /// Being encrypted, with a thumbnail and tags on the way.
    Processing,
    Ready,
    Failed,
}

/// A video, picture, or file in the vault. Its bytes and thumbnail sit encrypted on disk; the
/// key that opens them is sealed to the vault's public key.
/// The background pass that reads metadata, cuts a thumbnail and tags the media.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Analysis {
    Pending,
    Running,
    Done,
    Failed,
}

#[model(table = "media")]
pub struct Media {
    pub id: u64,
    pub folder_id: Option<u64>,
    pub kind: MediaKind,
    #[default]
    pub status: MediaStatus,
    pub title: String,
    pub file_name: String,
    pub mime: String,
    #[default]
    pub size: u64,
    pub duration: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    #[default]
    pub tags: Json<Vec<String>>,
    pub source_url: Option<String>,
    #[serde(skip)]
    pub sealed_key: Option<String>,
    /// The thumbnail has its own key, so the analysis job can seal it without the password.
    #[serde(skip)]
    pub thumbnail_key: Option<String>,
    /// The separately encrypted animated preview shown when hovering a video.
    #[serde(skip)]
    pub preview_key: Option<String>,
    /// Encrypted contact sheet used for timeline scrubbing previews.
    #[serde(skip)]
    pub storyboard_key: Option<String>,
    /// The encrypted CLIP embedding used for visual similarity.
    #[serde(skip)]
    pub vector_key: Option<String>,
    #[default]
    pub analysis: Analysis,
    #[serde(skip)]
    pub remote_id: Option<u64>,
    #[default]
    pub progress_bytes: u64,
    pub progress_total: Option<u64>,
    pub error: Option<String>,
    /// When this item entered the trash; files are permanently removed after 30 days.
    pub trashed_at: Option<Timestamp>,
    /// Keyed digest of the original file, so the same file is never stored twice.
    #[serde(skip)]
    #[default]
    pub content_hash: Option<String>,
    /// When the thumbnail was made; versions its URL so browsers can cache it forever.
    #[default]
    pub thumbnail_at: Option<Timestamp>,
    /// When the hover preview and timeline sprite were made.
    #[default]
    pub elements_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Media {
    pub fn has_thumbnail(&self) -> bool {
        self.thumbnail_key.is_some()
    }

    pub fn is_ready(&self) -> bool {
        self.status == MediaStatus::Ready && self.sealed_key.is_some()
    }

    pub fn is_pending(&self) -> bool {
        matches!(self.status, MediaStatus::Importing | MediaStatus::Processing)
    }

    pub fn is_trashed(&self) -> bool {
        self.trashed_at.is_some()
    }

    /// The encrypted file.
    pub fn sealed_path(&self) -> PathBuf {
        storage().join(format!("{}.bin", self.id))
    }

    /// The encrypted thumbnail.
    pub fn thumbnail_path(&self) -> PathBuf {
        storage().join(format!("{}.thumb.bin", self.id))
    }

    /// The encrypted embedding.
    pub fn vector_path(&self) -> PathBuf {
        storage().join(format!("{}.vec.bin", self.id))
    }

    /// The encrypted animated video preview.
    pub fn preview_path(&self) -> PathBuf {
        storage().join(format!("{}.preview.bin", self.id))
    }

    /// The encrypted thumbnail sprite used by the player's seek bar.
    pub fn storyboard_path(&self) -> PathBuf {
        storage().join(format!("{}.storyboard.bin", self.id))
    }

    /// Where a plain file waits while it's encrypted. Deleted as soon as that's done.
    pub fn staging_path(&self) -> PathBuf {
        storage().join("staging").join(self.id.to_string())
    }

    /// Removes the media's files from disk.
    pub async fn remove_files(&self) {
        for path in [
            self.sealed_path(),
            self.thumbnail_path(),
            self.vector_path(),
            self.preview_path(),
            self.storyboard_path(),
            self.staging_path(),
        ] {
            let _ = tokio::fs::remove_file(path).await;
        }
    }
}

/// The absolute directory that holds every encrypted file.
pub fn storage() -> PathBuf {
    let config = laravel::config();
    std::path::absolute(config.app.base_path.join(&config.section::<Vault>().storage)).unwrap_or_default()
}

/// Normalizes user and model tags: lowercase, trimmed, unique, in order.
pub fn clean_tags(tags: impl IntoIterator<Item = impl AsRef<str>>) -> Vec<String> {
    let mut clean: Vec<String> = Vec::new();

    for tag in tags {
        let tag = tag.as_ref().trim().trim_start_matches('#').to_lowercase();
        let tag: String = tag
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(40)
            .collect();
        if !tag.is_empty() && !clean.contains(&tag) {
            clean.push(tag);
        }
    }

    clean.truncate(30);
    clean
}

#[factory(Media)]
pub struct MediaFactory;

impl MediaFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Media> {
        create!(Media {
            folder_id: None::<u64>,
            kind: MediaKind::Video,
            status: MediaStatus::Ready,
            title: fake.sentence(),
            file_name: "clip.mp4",
            mime: "video/mp4",
            size: 1024_u64,
            duration: Some(12.5),
            width: Some(1280_u32),
            height: Some(720_u32),
            tags: Json(vec!["nature".to_owned()]),
            source_url: None::<String>,
            sealed_key: None::<String>,
            thumbnail_key: None::<String>,
            vector_key: None::<String>,
            remote_id: None::<u64>,
            progress_total: None::<u64>,
            error: None::<String>,
        })
    }
}
