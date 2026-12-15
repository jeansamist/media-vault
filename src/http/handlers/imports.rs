use laravel::db::Json;
use laravel::inertia::{self, Page, props};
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

#[laravel::query]
pub struct ImportPage {
    /// The folder the owner came from, preselected in the form.
    pub folder: Option<u64>,
    /// The import just queued, followed live on the page.
    pub media: Option<u64>,
}

/// The import page: paste a link, pick a quality, then follow the import as it lands.
pub async fn create(Query(page): Query<ImportPage>) -> laravel::Result<Page> {
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;
    let current = match page.media {
        Some(id) => Media::query().filter(Media::id.eq(id)).first().await?,
        None => None,
    };
    let recent = Media::query()
        .filter(Media::trashed_at.is_null())
        .filter(Media::source_url.is_not_null())
        .order_by(Media::id.desc())
        .limit(8)
        .get()
        .await?;

    Ok(inertia::render(
        "Imports/Create",
        props! { folders, current_folder => page.folder, current, recent },
    ))
}

/// Downloads the chosen format and imports it into the vault, in the background.
pub async fn store(Valid(form): Valid<NewImport>) -> laravel::Result<Redirect> {
    let (page_url, format) = match downloader::chosen(&form.probe_id, &form.format_id).await? {
        Ok(chosen) => chosen,
        Err(message) => invalid!(format_id => message),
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
        source_url: Some(page_url),
        sealed_key: None::<String>,
        thumbnail_key: None::<String>,
        vector_key: None::<String>,
        remote_id: None::<u64>,
        progress_total: format.filesize,
        error: None::<String>,
    })
    .await?;

    let id = media.id;
    ImportMedia { media, format }.dispatch().await?;

    Ok(Redirect::to(format!("/imports/new?media={id}")))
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
