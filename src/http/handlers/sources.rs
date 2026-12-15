use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;

use crate::jobs::{CheckSource, check_source::host_of};
use crate::models::{Folder, InstagramImport, RunStatus, Source};

#[laravel::input]
#[validate(authenticated)]
pub struct NewSource {
    #[validate(required, url, max_length(2048))]
    pub url: String,
    #[validate(max_length(120))]
    pub name: Option<String>,
    #[validate(exists(Folder::id))]
    pub folder_id: Option<u64>,
    #[validate(min_value(1), max_value(200))]
    pub max_pages: Option<u32>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SourceChanges {
    #[validate(required, max_length(120))]
    pub name: String,
    #[serde(default)]
    pub active: bool,
    #[validate(exists(Folder::id))]
    pub folder_id: Option<u64>,
    #[validate(required, min_value(1), max_value(200))]
    pub max_pages: u32,
}

/// Watched websites and Instagram imports, with what each last found.
pub async fn index() -> laravel::Result<Page> {
    let sources = Source::query().order_by(Source::id.desc()).get().await?;
    let instagram = InstagramImport::query()
        .order_by(InstagramImport::id.desc())
        .limit(20)
        .get()
        .await?;
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    Ok(inertia::render("Sources/Index", props! { sources, instagram, folders }))
}

/// Starts watching a website, and checks it right away.
pub async fn store(Valid(form): Valid<NewSource>) -> laravel::Result<Redirect> {
    let url = form.url.trim().to_owned();
    let name = form
        .name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| crate::models::site_name(&host_of(&url)));

    let source = create!(Source {
        url: &url,
        name: name,
        folder_id: form.folder_id,
        active: true,
        max_pages: form.max_pages.unwrap_or(25),
        status: RunStatus::Queued,
        last_checked_at: None::<laravel::time::Timestamp>,
        last_error: None::<String>,
    })
    .await?;
    CheckSource { source }.dispatch().await?;

    Ok(Redirect::to("/sources").with(
        "status",
        "Watching. The first check has started; after that it's every hour.",
    ))
}

pub async fn update(source: Source, Valid(form): Valid<SourceChanges>) -> laravel::Result<Redirect> {
    let mut source = source;
    update!(source {
        name: form.name.trim(),
        active: form.active,
        folder_id: form.folder_id,
        max_pages: form.max_pages,
    })
    .await?;

    Ok(Redirect::back().with("status", "Saved."))
}

/// Stops watching. Media already imported stays in the vault.
pub async fn destroy(source: Source) -> laravel::Result<Redirect> {
    source.delete().await?;

    Ok(Redirect::to("/sources").with(
        "status",
        "No longer watching that site. Everything it found stays in your vault.",
    ))
}
