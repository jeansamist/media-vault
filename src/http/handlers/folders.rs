use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{Folder, Media};

#[laravel::input]
#[validate(authenticated)]
pub struct NewFolder {
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(exists(Folder::id))]
    pub parent_id: Option<u64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct FolderChanges {
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(exists(Folder::id))]
    pub parent_id: Option<u64>,
}

pub async fn store(Valid(form): Valid<NewFolder>) -> laravel::Result<Redirect> {
    let folder = create!(Folder {
        name: form.name.trim(),
        parent_id: form.parent_id,
        site: None::<String>
    })
    .await?;

    Ok(Redirect::to(format!("/?folder={}", folder.id)))
}

/// Renames or moves a folder. A folder can't move inside itself.
pub async fn update(folder: Folder, Valid(form): Valid<FolderChanges>) -> laravel::Result<Redirect> {
    if let Some(parent) = form.parent_id
        && folder.contains(parent).await?
    {
        invalid!(parent_id => "A folder can't go inside itself.");
    }

    let mut folder = folder;
    update!(folder {
        name: form.name.trim(),
        parent_id: form.parent_id
    })
    .await?;

    Ok(Redirect::back().with("status", "Folder saved."))
}

/// Deletes a folder but nothing in it: its media and subfolders move up a level.
pub async fn destroy(folder: Folder) -> laravel::Result<Redirect> {
    update!(Media::query().filter(Media::folder_id.eq(folder.id)) { folder_id: folder.parent_id }).await?;
    update!(Folder::query().filter(Folder::parent_id.eq(folder.id)) { parent_id: folder.parent_id }).await?;

    let parent = folder.parent_id;
    let name = folder.name.clone();
    folder.delete().await?;

    let to = parent
        .map(|id| format!("/?folder={id}"))
        .unwrap_or_else(|| "/".to_owned());
    Ok(Redirect::to(to).with(
        "status",
        format!("“{name}” was removed. Its contents moved up a level."),
    ))
}
