use laravel::model::update;
use laravel::prelude::*;

use crate::models::{Folder, Media};

#[laravel::input]
#[validate(authenticated)]
pub struct NewLocation {
    #[validate(exists(Folder::id))]
    pub folder_id: Option<u64>,
}

/// Moves media into a folder, or back to the top of the library.
pub async fn update(media: Media, Valid(form): Valid<NewLocation>) -> laravel::Result<Redirect> {
    let mut media = media;
    update!(media {
        folder_id: form.folder_id
    })
    .await?;

    Ok(Redirect::back().with("status", "Moved."))
}
