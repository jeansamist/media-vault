use laravel::model::update;
use laravel::prelude::*;

use crate::models::Media;

/// Several trashed items at once: the ones picked, or the whole trash with `all`.
#[laravel::input]
#[validate(authenticated)]
pub struct TrashSelection {
    #[validate(max_items(1000))]
    pub ids: Vec<u64>,
    pub all: Option<bool>,
}

impl TrashSelection {
    async fn media(&self) -> laravel::Result<Vec<Media>> {
        let trashed = Media::query().filter(Media::trashed_at.is_not_null()).get().await?;
        Ok(match self.all {
            Some(true) => trashed,
            _ => trashed
                .into_iter()
                .filter(|media| self.ids.contains(&media.id))
                .collect(),
        })
    }
}

/// Puts the selection back in the library.
pub async fn update(Valid(form): Valid<TrashSelection>) -> laravel::Result<Redirect> {
    let media = form.media().await?;
    for mut item in media.iter().cloned() {
        update!(item {
            trashed_at: None::<laravel::time::Timestamp>
        })
        .await?;
    }

    Ok(Redirect::to("/trash").with("status", restored(media.len())))
}

/// Deletes the selection and its encrypted files for good.
pub async fn destroy(Valid(form): Valid<TrashSelection>) -> laravel::Result<Redirect> {
    let media = form.media().await?;
    let count = media.len();
    for item in media {
        item.remove_files().await;
        item.delete().await?;
    }

    Ok(Redirect::to("/trash").with("status", deleted(count)))
}

fn restored(count: usize) -> String {
    match count {
        1 => "1 item restored to your library.".into(),
        count => format!("{count} items restored to your library."),
    }
}

fn deleted(count: usize) -> String {
    match count {
        1 => "1 item permanently deleted.".into(),
        count => format!("{count} items permanently deleted."),
    }
}
