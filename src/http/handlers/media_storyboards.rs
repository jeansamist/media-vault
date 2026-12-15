use laravel::prelude::*;

use crate::models::Media;
use crate::services::sealed_file;
use crate::support::keyring;
use crate::support::sealed_response::IMMUTABLE;

const COLUMNS: u64 = 5;
const ROWS: u64 = 4;
const FRAME_WIDTH: u64 = 160;
const FRAME_HEIGHT: u64 = 90;

pub async fn track(media: Media) -> laravel::Result<Response> {
    laravel::abort_unless(!media.is_trashed() && media.storyboard_key.is_some(), 404)?;
    let duration = media.duration.or_abort(404)?;
    let frames = COLUMNS * ROWS;
    let total_ms = (duration * 1000.0).round() as u64;
    let interval = total_ms.div_ceil(frames);
    let mut vtt = String::from("WEBVTT\n\n");
    let version: String = media
        .elements_at
        .as_ref()
        .map(|at| at.to_string())
        .unwrap_or_default()
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect();

    for index in 0..frames {
        let start = index * interval;
        if start >= total_ms {
            break;
        }
        let end = ((index + 1) * interval).min(total_ms);
        let x = (index % COLUMNS) * FRAME_WIDTH;
        let y = (index / COLUMNS) * FRAME_HEIGHT;
        vtt.push_str(&format!(
            "{} --> {}\n/media/{}/storyboard?v={version}#xywh={x},{y},{FRAME_WIDTH},{FRAME_HEIGHT}\n\n",
            timestamp(start),
            timestamp(end),
            media.id,
        ));
    }

    Ok(vtt
        .into_response()
        .with_header("content-type", "text/vtt; charset=utf-8"))
}

pub async fn image(session: Session, media: Media) -> laravel::Result<Response> {
    laravel::abort_unless(!media.is_trashed(), 404)?;
    let sealed_key = media.storyboard_key.as_deref().or_abort(404)?;
    let secret = keyring::current(&session).or_abort(401)?;
    let key = secret.open_file_key(sealed_key)?;
    let bytes = sealed_file::open_bytes(&media.storyboard_path(), &key).await?;

    Ok(bytes
        .into_response()
        .with_header("content-type", "image/jpeg")
        .with_header("cache-control", IMMUTABLE))
}

fn timestamp(milliseconds: u64) -> String {
    let hours = milliseconds / 3_600_000;
    let minutes = milliseconds / 60_000 % 60;
    let seconds = milliseconds / 1000 % 60;
    let milliseconds = milliseconds % 1000;
    format!("{hours:02}:{minutes:02}:{seconds:02}.{milliseconds:03}")
}
