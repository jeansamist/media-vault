use laravel::db::Json;
use laravel::http::UploadedFile;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;

use crate::jobs::AnalyzeMedia;
use crate::models::{Folder, Media, MediaKind, MediaStatus, User, clean_tags};
use crate::services::ingest::{self, mime_for_extension};
use crate::services::recommender::Catalog;
use crate::support::keyring;

#[laravel::input]
#[validate(authenticated)]
pub struct NewMedia {
    #[validate(required)]
    pub file: UploadedFile,
    #[serde(default)]
    pub tags: Vec<String>,
    #[validate(exists(Folder::id))]
    pub folder_id: Option<u64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct MediaChanges {
    #[validate(required, max_length(500))]
    pub title: String,
    #[serde(default)]
    #[validate(max_items(30))]
    pub tags: Vec<String>,
}

/// Encrypts an upload straight away. The plain copy only exists as the request's temporary file.
pub async fn store(
    owner: laravel::auth::Authenticated<User>,
    Valid(form): Valid<NewMedia>,
) -> laravel::Result<Redirect> {
    let file = &form.file;
    let client_name = file.client_name().to_owned();
    let extension = client_name
        .rsplit_once('.')
        .map(|(_, extension)| extension.to_owned())
        .unwrap_or_default();
    let mime = file
        .content_type()
        .map(str::to_owned)
        .unwrap_or_else(|| mime_for_extension(&extension).to_owned());
    let title = client_name
        .rsplit_once('.')
        .map(|(stem, _)| stem)
        .unwrap_or(&client_name)
        .to_owned();

    let fingerprint = ingest::fingerprint(file.path()).await?;
    if let Some(existing) = ingest::duplicate_of(&fingerprint).await? {
        return Ok(Redirect::to(format!("/media/{}", existing.id)).with(
            "status",
            format!("This file is already in your vault as “{}”.", existing.title),
        ));
    }

    let media = create!(Media {
        folder_id: form.folder_id,
        kind: MediaKind::from_mime(&mime),
        status: MediaStatus::Processing,
        title: title.chars().take(500).collect::<String>(),
        file_name: client_name.chars().take(500).collect::<String>(),
        mime: &mime,
        duration: None::<f64>,
        width: None::<u32>,
        height: None::<u32>,
        tags: Json(clean_tags(&form.tags)),
        source_url: None::<String>,
        sealed_key: None::<String>,
        thumbnail_key: None::<String>,
        vector_key: None::<String>,
        remote_id: None::<u64>,
        progress_total: None::<u64>,
        error: None::<String>,
    })
    .await?;

    let sealed = ingest::seal(&media, file.path(), &owner.public_key).await;
    let (size, sealed_key) = match sealed {
        Ok(sealed) => sealed,
        Err(error) => {
            media.remove_files().await;
            media.delete().await?;
            return Err(error);
        }
    };
    ingest::stage(file.path(), &media).await?;

    let mut media = media;
    update!(media {
        status: MediaStatus::Ready,
        size: size,
        sealed_key: Some(sealed_key),
        content_hash: Some(fingerprint),
    })
    .await?;
    let title = media.title.clone();
    AnalyzeMedia { media }.dispatch().await?;

    Ok(Redirect::back().with(
        "status",
        format!("“{title}” is encrypted. Thumbnail and tags are on the way."),
    ))
}

pub async fn show(session: Session, media: Media) -> laravel::Result<Page> {
    let secret = keyring::current(&session).or_abort(401)?;
    let related = Catalog::load(&secret).await?.related(media.id, 16);

    let trail = match media.folder_id {
        Some(id) => match Folder::find(id).await? {
            Some(folder) => folder.trail().await?,
            None => Vec::new(),
        },
        None => Vec::new(),
    };
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    Ok(inertia::render("Media/Show", props! { media, related, trail, folders }))
}

pub async fn update(media: Media, Valid(form): Valid<MediaChanges>) -> laravel::Result<Redirect> {
    let mut media = media;
    update!(media {
        title: form.title.trim(),
        tags: Json(clean_tags(&form.tags)),
    })
    .await?;

    Ok(Redirect::back().with("status", "Saved."))
}

pub async fn destroy(media: Media) -> laravel::Result<Redirect> {
    media.remove_files().await;
    let title = media.title.clone();
    media.delete().await?;

    Ok(Redirect::to("/").with("status", format!("“{title}” was deleted for good.")))
}
