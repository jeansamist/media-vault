use laravel::db::Json;
use laravel::http::{Json as HttpJson, Response, UploadedFile};
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::ValidRequest;

use crate::jobs::ProcessUpload;
use crate::models::{Folder, Media, MediaKind, MediaStatus, Moment, User, clean_tags};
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
    form: ValidRequest<NewMedia>,
) -> laravel::Result<Response> {
    let request = form.request();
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

    ingest::stage(file.path(), &media).await?;
    ProcessUpload {
        media,
        public_key: owner.public_key.clone(),
    }
    .dispatch()
    .await?;

    if request.header("x-vault-upload").is_some() {
        return Ok(HttpJson(serde_json::json!({ "staged": true })).into_response());
    }

    Ok(Redirect::to("/uploads").into_response())
}

pub async fn show(session: Session, media: Media) -> laravel::Result<Page> {
    laravel::abort_unless(!media.is_trashed(), 404)?;
    let secret = keyring::current(&session).or_abort(401)?;

    let trail = match media.folder_id {
        Some(id) => match Folder::find(id).await? {
            Some(folder) => folder.trail().await?,
            None => Vec::new(),
        },
        None => Vec::new(),
    };
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;
    let (before, after) = (neighbours(&media, true).await?, neighbours(&media, false).await?);
    let (previous, next) = (before.first().cloned(), after.first().cloned());
    let moments = Moment::query()
        .filter(Moment::media_id.eq(media.id))
        .order_by(Moment::start_time.asc())
        .get()
        .await?;

    // Stepping through photos asks for just the photo; the suggestions stay as they were.
    let id = media.id;
    let related = inertia::lazy(async move || Ok::<_, laravel::Error>(Catalog::load(&secret).await?.related(id, 16)));

    Ok(inertia::render(
        "Media/Show",
        props! { media, related => related, trail, folders, previous, next, before, after, moments },
    ))
}

/// How many items on each side the page loads ahead, so stepping through feels instant.
const LOOKAHEAD: u64 = 10;

/// The items of the same kind before (newer) or after (older) this one in library order, nearest
/// first: within its folder, or across the library when it has none.
async fn neighbours(media: &Media, newer: bool) -> laravel::Result<Vec<Media>> {
    let mut query = Media::query()
        .filter(Media::trashed_at.is_null())
        .filter(Media::kind.eq(media.kind))
        .filter(Media::status.eq(MediaStatus::Ready));
    if let Some(folder) = media.folder_id {
        query = query.filter(Media::folder_id.eq(folder));
    }
    let found = match newer {
        true => {
            query
                .filter(Media::id.gt(media.id))
                .order_by(Media::id.asc())
                .limit(LOOKAHEAD)
                .get()
                .await?
        }
        false => {
            query
                .filter(Media::id.lt(media.id))
                .order_by(Media::id.desc())
                .limit(LOOKAHEAD)
                .get()
                .await?
        }
    };
    Ok(found)
}

pub async fn update(media: Media, Valid(form): Valid<MediaChanges>) -> laravel::Result<Redirect> {
    let mut media = media;
    laravel::abort_unless(!media.is_trashed(), 404)?;
    update!(media {
        title: form.title.trim(),
        tags: Json(clean_tags(&form.tags)),
    })
    .await?;

    Ok(Redirect::back().with("status", "Saved."))
}

pub async fn destroy(media: Media) -> laravel::Result<Redirect> {
    let mut media = media;
    laravel::abort_unless(!media.is_trashed(), 404)?;
    update!(media {
        trashed_at: Some(laravel::now())
    })
    .await?;

    Ok(Redirect::to("/trash").with("status", "Moved to trash. You can restore it for 30 days."))
}
