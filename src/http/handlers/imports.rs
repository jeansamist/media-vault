use laravel::db::Json;
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::jobs::ImportMedia;
use crate::models::{Folder, Media, MediaKind, MediaStatus, clean_tags};
use crate::services::downloader;

#[laravel::input]
#[validate(authenticated)]
pub struct NewImport {
    #[validate(required, max_length(64))]
    pub probe_id: String,
    #[validate(required, max_length(512))]
    pub format_id: String,
    #[validate(required, url, max_length(4096))]
    pub url: String,
    #[validate(required, max_length(500))]
    pub title: String,
    #[serde(default)]
    pub tags: Vec<String>,
    /// A folder of the owner's choosing; otherwise the site's own folder.
    #[validate(exists(Folder::id))]
    pub folder_id: Option<u64>,
}

/// Has the downloader fetch the video, then imports it into the vault in the background.
pub async fn store(Valid(form): Valid<NewImport>) -> laravel::Result<Redirect> {
    let remote = match downloader::start(&form.probe_id, &form.format_id).await {
        Ok(Ok(remote)) => remote,
        Ok(Err(message)) => invalid!(format_id => message),
        Err(error) => invalid!(format_id => error.to_string()),
    };

    let folder_id = match form.folder_id {
        Some(id) => Some(id),
        None => match site_of(&form.url) {
            Some(host) => Some(Folder::for_site(&host).await?.id),
            None => None,
        },
    };

    let media = create!(Media {
        folder_id: folder_id,
        kind: MediaKind::Video,
        status: MediaStatus::Importing,
        title: form.title.trim().chars().take(500).collect::<String>(),
        file_name: "",
        mime: "video/mp4",
        duration: None::<f64>,
        width: None::<u32>,
        height: None::<u32>,
        tags: Json(clean_tags(&form.tags)),
        source_url: Some(form.url.trim().to_owned()),
        sealed_key: None::<String>,
        thumbnail_key: None::<String>,
        vector_key: None::<String>,
        remote_id: Some(remote.id),
        progress_total: remote.total_bytes,
        error: None::<String>,
    })
    .await?;

    ImportMedia { media }.dispatch().await?;

    Ok(Redirect::to("/").with(
        "status",
        "Importing. It'll be encrypted and ready in your library shortly.",
    ))
}

/// The host of a page link, like `youtube.com`.
fn site_of(url: &str) -> Option<String> {
    let rest = url.trim().split_once("://")?.1;
    let host = rest
        .split(['/', '?', '#'])
        .next()?
        .rsplit('@')
        .next()?
        .split(':')
        .next()?;

    (!host.is_empty()).then(|| host.trim_start_matches("www.").to_lowercase())
}
