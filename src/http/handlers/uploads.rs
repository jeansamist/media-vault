use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::models::Folder;

#[laravel::query]
pub struct Filters {
    pub folder: Option<u64>,
}

pub async fn index(Query(filters): Query<Filters>) -> laravel::Result<Page> {
    let folders = Folder::query().order_by(Folder::name.asc()).get().await?;
    Ok(inertia::render(
        "Uploads/Index",
        props! { folders, current_folder => filters.folder },
    ))
}
