use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::jobs::ImportInstagram;
use crate::models::{Folder, InstagramImport, RunStatus};

#[laravel::input]
#[validate(authenticated)]
pub struct NewInstagramImport {
    #[validate(required, url, max_length(2048))]
    pub url: String,
    #[validate(exists(Folder::id))]
    pub folder_id: Option<u64>,
}

/// Imports an Instagram profile's posts and reels, or a single post or reel.
pub async fn store(Valid(form): Valid<NewInstagramImport>) -> laravel::Result<Redirect> {
    let url = form.url.trim().to_owned();
    let host = crate::jobs::check_source::host_of(&url);
    if host != "instagram.com" && !host.ends_with(".instagram.com") {
        invalid!(url => "Paste an instagram.com link: a profile, a post, or a reel.");
    }

    let import = create!(InstagramImport {
        url: &url,
        status: RunStatus::Queued,
        folder_id: form.folder_id,
        error: None::<String>
    })
    .await?;
    ImportInstagram { import }.dispatch().await?;

    Ok(Redirect::to("/sources").with("status", "Importing from Instagram in the background."))
}
