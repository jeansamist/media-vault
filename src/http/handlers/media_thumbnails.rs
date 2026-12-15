use laravel::prelude::*;

use crate::models::Media;
use crate::services::sealed_file;
use crate::support::keyring;
use crate::support::sealed_response::IMMUTABLE;

pub async fn show(session: Session, media: Media) -> laravel::Result<Response> {
    laravel::abort_unless(!media.is_trashed(), 404)?;
    let sealed_key = media.thumbnail_key.as_deref().or_abort(404)?;
    let secret = keyring::current(&session).or_abort(401)?;
    let key = secret.open_file_key(sealed_key)?;
    let bytes = sealed_file::open_bytes(&media.thumbnail_path(), &key).await?;

    Ok(bytes
        .into_response()
        .with_header("content-type", "image/jpeg")
        .with_header("cache-control", IMMUTABLE))
}
