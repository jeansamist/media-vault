use laravel::model::create;
use laravel::prelude::*;

use crate::models::KeptItem;

#[laravel::input]
#[validate(authenticated)]
pub struct Keep {
    #[validate(required, max_items(300))]
    pub ids: Vec<u64>,
    #[validate(required, one_of("skipped", "broken", "duplicate"))]
    pub reason: String,
}

/// Dismisses clean-up suggestions so they stop coming back.
pub async fn store(Valid(form): Valid<Keep>) -> laravel::Result<Redirect> {
    for id in form.ids {
        let exists = KeptItem::query()
            .filter(KeptItem::media_id.eq(id))
            .filter(KeptItem::reason.eq(form.reason.as_str()))
            .first()
            .await?
            .is_some();
        if !exists {
            create!(KeptItem {
                media_id: id,
                reason: form.reason.as_str(),
            })
            .await?;
        }
    }

    Ok(Redirect::back().with("status", "Kept. It won't be suggested again."))
}
