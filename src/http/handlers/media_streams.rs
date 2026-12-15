use laravel::prelude::*;

use crate::models::Media;
use crate::support::keyring;
use crate::support::sealed_response::sealed_response;

/// The decrypted file, inline, with range support so the player can seek.
pub async fn show(session: Session, media: Media, request: Request) -> laravel::Result<Response> {
    laravel::abort_unless(media.is_ready() && !media.is_trashed(), 404)?;
    let secret = keyring::current(&session).or_abort(401)?;
    let key = secret.open_file_key(media.sealed_key.as_deref().unwrap_or_default())?;

    sealed_response(&media.sealed_path(), &key, &media.mime, request.header("range"), None).await
}
