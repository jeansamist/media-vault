use laravel::prelude::*;

use crate::models::Media;
use crate::support::keyring;
use crate::support::sealed_response::sealed_response;

/// The decrypted file as a download, under its original name.
pub async fn show(session: Session, media: Media, request: Request) -> laravel::Result<Response> {
    laravel::abort_unless(media.is_ready() && !media.is_trashed(), 404)?;
    let secret = keyring::current(&session).or_abort(401)?;
    let key = secret.open_file_key(media.sealed_key.as_deref().unwrap_or_default())?;

    let name: String = media
        .file_name
        .chars()
        .filter(|c| !c.is_control() && *c != '"' && *c != '\\')
        .collect();
    let disposition = format!("attachment; filename=\"{name}\"");

    sealed_response(
        &media.sealed_path(),
        &key,
        &media.mime,
        request.header("range"),
        Some(disposition),
    )
    .await
}
