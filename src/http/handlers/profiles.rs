use laravel::auth::Authenticated;
use laravel::model::update;
use laravel::prelude::*;

use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct ProfileChanges {
    #[validate(required, max_length(80))]
    pub name: String,
}

pub async fn update(owner: Authenticated<User>, Valid(form): Valid<ProfileChanges>) -> laravel::Result<Redirect> {
    let mut owner = (*owner).clone();
    update!(owner { name: form.name.trim() }).await?;

    Ok(Redirect::back().with("status", "Profile saved."))
}
