use laravel::prelude::*;

use crate::models::Media;
use crate::services::sealed_file::Reader;
use crate::support::keyring;
use crate::support::sealed_response::{IMMUTABLE, sealed_response};

/// The hover preview: a short MP4, or an animated WebP for media analyzed before previews
/// became videos. Served with range support, which Safari needs to play video.
pub async fn show(session: Session, media: Media, request: Request) -> laravel::Result<Response> {
    laravel::abort_unless(!media.is_trashed(), 404)?;
    let sealed_key = media.preview_key.as_deref().or_abort(404)?;
    let secret = keyring::current(&session).or_abort(401)?;
    let key = secret.open_file_key(sealed_key)?;

    let reader = Reader::open(&media.preview_path(), &key).await?;
    let webp = !reader.is_empty() && reader.chunk(0)?.starts_with(b"RIFF");
    let mime = if webp { "image/webp" } else { "video/mp4" };

    let response = sealed_response(&media.preview_path(), &key, mime, request.header("range"), None).await?;
    Ok(response.with_header("cache-control", IMMUTABLE))
}
