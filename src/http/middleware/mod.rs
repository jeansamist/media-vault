mod handle_inertia_requests;

use laravel::auth::Auth;
use laravel::http::{Next, middleware};
use laravel::prelude::*;

pub use handle_inertia_requests::HandleInertiaRequests;

use crate::models::User;
use crate::support::keyring;

/// Signed in isn't enough: the session must also hold the unlocked key. After a restart the
/// key is gone, so the owner signs in again with the password.
#[middleware]
pub async fn ensure_unlocked(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    let session = request.session()?;
    if keyring::current(session).is_some() {
        return Ok(next.run(request).await);
    }

    auth.logout().await?;
    if request.wants_json() {
        laravel::abort!(401);
    }

    Ok(Redirect::to("/login")
        .with(
            "status",
            "Your vault locked itself. Enter your password to open it again.",
        )
        .into_response())
}

/// Security headers for every page: the vault never wants to be framed or cached by others.
#[middleware]
pub async fn secure_headers(request: Request, next: Next) -> Response {
    next.run(request).await.with_headers([
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
        ("x-content-type-options", "nosniff"),
    ])
}
