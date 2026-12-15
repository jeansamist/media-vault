use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;

use crate::models::{Folder, Media};

#[laravel::input]
#[validate(authenticated)]
pub struct BulkTrash {
    #[validate(required, max_items(300))]
    pub ids: Vec<u64>,
}

pub async fn index() -> laravel::Result<Page> {
    let media = Media::query()
        .filter(Media::trashed_at.is_not_null())
        .order_by(Media::trashed_at.desc())
        .get()
        .await?;
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;

    Ok(inertia::render("Trash/Index", props! { media, folders }))
}

pub async fn restore(mut media: Media) -> laravel::Result<Redirect> {
    laravel::abort_unless(media.is_trashed(), 404)?;
    update!(media {
        trashed_at: None::<laravel::time::Timestamp>
    })
    .await?;

    Ok(Redirect::to("/trash").with("status", "Restored to your library."))
}

pub async fn store(Valid(form): Valid<BulkTrash>) -> laravel::Result<Redirect> {
    let trashed_at = laravel::now();
    for id in form.ids {
        if let Some(mut media) = Media::find(id).await?
            && !media.is_trashed()
        {
            update!(media {
                trashed_at: Some(trashed_at.clone())
            })
            .await?;
        }
    }

    Ok(Redirect::back().with("status", "Selected items moved to trash."))
}

pub async fn destroy(media: Media) -> laravel::Result<Redirect> {
    laravel::abort_unless(media.is_trashed(), 404)?;
    media.remove_files().await;
    media.delete().await?;

    Ok(Redirect::to("/trash").with("status", "Permanently deleted."))
}
