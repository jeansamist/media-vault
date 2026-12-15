//! Serves an encrypted file as plain bytes, decrypting only the chunks a range asks for, so
//! players can seek through long videos.

use std::path::Path;

use laravel::http::Streamed;
use laravel::prelude::*;

use crate::services::crypto::FileKey;
use crate::services::sealed_file::Reader;

pub async fn sealed_response(
    path: &Path,
    key: &FileKey,
    mime: &str,
    range: Option<&str>,
    disposition: Option<String>,
) -> laravel::Result<Response> {
    let mut reader = Reader::open(path, key).await?;
    let len = reader.len();

    let Some((start, end, partial)) = byte_range(range, len) else {
        return Ok(
            ().into_response()
                .with_status(StatusCode::RANGE_NOT_SATISFIABLE)
                .with_header("content-range", format!("bytes */{len}")),
        );
    };

    let body = Streamed::channel(async move |sender| {
        if len == 0 {
            return Ok(());
        }

        const RESPONSE_CHUNK: usize = 1024 * 1024;
        let chunk_size = reader.chunk_size();
        let mut index = start / chunk_size;
        let mut output = Vec::with_capacity(RESPONSE_CHUNK);
        while index * chunk_size <= end {
            let chunk = reader.chunk(index).await?;
            let offset = index * chunk_size;
            let from = start.saturating_sub(offset) as usize;
            let to = ((end - offset + 1) as usize).min(chunk.len());

            output.extend_from_slice(&chunk[from..to]);
            if output.len() >= RESPONSE_CHUNK {
                sender.send(std::mem::take(&mut output)).await?;
                output = Vec::with_capacity(RESPONSE_CHUNK);
            }
            index += 1;
        }
        if !output.is_empty() {
            sender.send(output).await?;
        }

        Ok(())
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
