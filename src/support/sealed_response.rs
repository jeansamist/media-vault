//! Serves an encrypted file as plain bytes, decrypting only the chunks a range asks for, so
//! players can seek through long videos.

use std::path::Path;

use laravel::http::Streamed;
use laravel::prelude::*;

use crate::services::crypto::FileKey;
use crate::services::sealed_file::Reader;

/// For derived images whose URLs carry a version: they never change at a given URL.
pub const IMMUTABLE: &str = "private, max-age=31536000, immutable";

/// The most a single open-ended range request is answered with.
const PLAYBACK_WINDOW: u64 = 16 * 1024 * 1024;
/// Chunks decrypted in parallel per step, and how many may wait to be sent.
const PARALLEL_CHUNKS: u64 = 4;
const READ_AHEAD: usize = 8;

pub async fn sealed_response(
    path: &Path,
    key: &FileKey,
    mime: &str,
    range: Option<&str>,
    disposition: Option<String>,
) -> laravel::Result<Response> {
    let reader = Reader::open(path, key).await?;
    let len = reader.len();

    let Some((start, end, partial)) = byte_range(range, len) else {
        return Ok(
            ().into_response()
                .with_status(StatusCode::RANGE_NOT_SATISFIABLE)
                .with_header("content-range", format!("bytes */{len}")),
        );
    };

    // A player asking for "everything from here" gets a bounded slice and asks again as it
    // plays. Open-ended responses would otherwise hold one of the browser's few connections
    // per host until the end of the file, starving thumbnails and other requests.
    let end = if open_ended(range) {
        end.min(start + PLAYBACK_WINDOW - 1)
    } else {
        end
    };

    let body = Streamed::channel(async move |sender| {
        if len == 0 {
            return Ok(());
        }

        // Decrypt off the async runtime, several chunks at a time across cores, staying a few
        // chunks ahead of the network.
        let (pieces, mut received) = tokio::sync::mpsc::channel::<Vec<u8>>(READ_AHEAD);
        let producer = laravel::task::spawn_blocking(move || {
            reader.for_each_piece(start, end, PARALLEL_CHUNKS, |piece| {
                pieces
                    .blocking_send(piece)
                    .map_err(|_| laravel::Error::msg("The client went away."))
            })
        });

        while let Some(piece) = received.recv().await {
            sender.send(piece).await?;
        }
        producer.await?
    })
    .content_type(mime.to_owned());

    let mut response = body
        .into_response()
        .with_header("accept-ranges", "bytes")
        .with_header("content-length", if len == 0 { 0 } else { end - start + 1 }.to_string())
        .with_header("cache-control", "private, no-store")
        .with_header("x-content-type-options", "nosniff");

    if partial {
        response = response
            .with_status(StatusCode::PARTIAL_CONTENT)
            .with_header("content-range", format!("bytes {start}-{end}/{len}"));
    }
    if let Some(disposition) = disposition {
        response = response.with_header("content-disposition", disposition);
    }

    Ok(response)
}

fn open_ended(range: Option<&str>) -> bool {
    range
        .and_then(|header| header.trim().strip_prefix("bytes="))
        .is_some_and(|spec| !spec.contains(',') && spec.trim().ends_with('-'))
}

/// Resolves a `Range` header against a file of `len` bytes into `(start, end, partial)`,
/// or `None` when the range can't be satisfied.
pub fn byte_range(header: Option<&str>, len: u64) -> Option<(u64, u64, bool)> {
    let whole = Some((0, len.saturating_sub(1), false));
    let Some(spec) = header.and_then(|header| header.trim().strip_prefix("bytes=")) else {
        return whole;
    };
    // Multiple ranges are rare for media; serve the whole file instead...
    if spec.contains(',') || len == 0 {
        return whole;
    }

    let (start, end) = spec.split_once('-')?;
    let (start, end) = match (start.trim(), end.trim()) {
        ("", suffix) => {
            let suffix: u64 = suffix.parse().ok()?;
            (len.saturating_sub(suffix), len - 1)
        }
        (start, "") => (start.parse().ok()?, len - 1),
        (start, end) => (start.parse().ok()?, end.parse::<u64>().ok()?.min(len - 1)),
    };

    (start <= end && start < len).then_some((start, end, true))
}
