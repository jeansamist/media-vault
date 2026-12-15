//! Imports from links, done by the vault itself: the extractor reads the page, then the file is
//! fetched straight into the vault's private staging area, where it is encrypted.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use laravel::cache;
use laravel::prelude::*;
use laravel::process::Process;
use laravel::task;
use serde::{Deserialize, Serialize};

use crate::config::vault::Vault;
use crate::services::extractor::{self, ExtractorFailed, MediaFormat, MediaStream};
use crate::services::transfer::{self, Progress};

/// What the import form needs to choose a format. Stream URLs and request headers stay on the
/// server, in the probe cache.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Probe {
    pub id: String,
    pub url: String,
    /// How the extractor found the video: a site extractor, the page, an embed or a browser.
    pub strategy: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub duration: Option<f64>,
    pub uploader: Option<String>,
    pub extractor: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub formats: Vec<Format>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Format {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub height: Option<u32>,
    pub fps: Option<f64>,
    pub ext: String,
    pub vcodec: Option<String>,
    pub acodec: Option<String>,
    pub filesize: Option<u64>,
    #[serde(default)]
    pub filesize_estimated: bool,
    pub engine: Option<String>,
}

/// A page read earlier, kept for a couple of hours so the owner can pick a format.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Cached {
    url: String,
    probe: extractor::Probe,
}

/// Whether the extractor is installed, so links can be imported at all.
pub fn configured() -> bool {
    let config = laravel::config();
    let vault = config.section::<Vault>();
    let base = &config.app.base_path;
    let present = |path: &str| !path.contains('/') || base.join(path).exists();

    present(&vault.extractor) && present(&vault.extractor_python)
}

/// Reads a page and remembers what it found. `Err` holds a reason fit to show the owner. With a
/// progress token, each stage the extractor reports can be polled while the owner waits.
pub async fn probe(url: &str, progress: Option<&str>) -> laravel::Result<Result<Probe, String>> {
    let url = url.trim().to_owned();
    let outcome = extractor::probe(&url, |stage| {
        let token = progress.map(str::to_owned);
        async move {
            if let Some(token) = token
                && let Err(error) = cache::put(&stage_key(&token), stage, 10.minutes()).await
            {
                tracing::debug!(%error, "could not record probe progress");
            }
        }
    })
    .await;
    if let Some(token) = progress {
        let _ = cache::forget(&stage_key(token)).await;
    }

    let found = match outcome {
        Ok(found) => found,
        Err(error) => match error.downcast_ref::<ExtractorFailed>() {
            Some(failure) => return Ok(Err(failure.0.clone())),
            None => return Err(error),
        },
    };

    let id = laravel::str::uuid7().to_string();
    let entry = Cached {
        url: url.clone(),
        probe: found.clone(),
    };
    cache::put(&key(&id), entry, 2.hours()).await?;

    Ok(Ok(Probe {
        id,
        url,
        strategy: found.strategy,
        title: found.title,
        thumbnail: found.thumbnail,
        duration: found.duration,
        uploader: found.uploader,
        extractor: found.extractor,
        tags: found.tags,
        formats: found.formats.into_iter().map(Format::from).collect(),
    }))
}

/// The page and format the owner picked from an earlier probe.
pub async fn chosen(probe_id: &str, format_id: &str) -> laravel::Result<Result<(String, MediaFormat), String>> {
    let Some(entry) = cache::get::<Cached>(&key(probe_id)).await? else {
        return Ok(Err("This link expired. Paste it again to fetch fresh formats.".into()));
    };
    let Some(format) = entry.probe.formats.into_iter().find(|format| format.id == format_id) else {
        return Ok(Err("Choose one of the available formats.".into()));
    };

    Ok(Ok((entry.url, format)))
}

/// Downloads a format into `directory`. Plain files go through the parallel range engine;
/// anything it can't handle falls back to yt-dlp through the extractor.
pub async fn fetch(
    page_url: &str,
    format: &MediaFormat,
    directory: &Path,
    progress: &Progress,
) -> laravel::Result<(PathBuf, u64)> {
    if format.is_direct() {
        match fetch_streams(format, directory, progress).await {
            Ok(file) => return Ok(file),
            Err(error) => {
                tracing::info!(%error, "range engine failed, falling back to yt-dlp");
                progress.downloaded.store(0, Ordering::Relaxed);
                progress.total.store(0, Ordering::Relaxed);
                progress.merging.store(false, Ordering::Relaxed);
                let _ = tokio::fs::remove_dir_all(directory).await;
                crate::services::ingest::private_dir(directory).await?;
            }
        }
    }

    let (path, size) = extractor::download(page_url, format, &directory.to_string_lossy(), "media", progress).await?;
    Ok((PathBuf::from(path), size))
}

/// The extractor's own explanation of a failure, when it gave one.
pub fn failure_message(error: &laravel::Error) -> String {
    match error.downcast_ref::<ExtractorFailed>() {
        Some(failure) => failure.0.clone(),
        None => error.to_string().chars().take(300).collect(),
    }
}

async fn fetch_streams(format: &MediaFormat, directory: &Path, progress: &Progress) -> laravel::Result<(PathBuf, u64)> {
    let connections = laravel::config().section::<Vault>().import_connections;
    let parts: Vec<PathBuf> = format
        .streams
        .iter()
        .map(|stream| directory.join(format!("{}.part.{}", stream.role, stream_ext(stream, format))))
        .collect();

    let fetches = format.streams.iter().zip(&parts).collect::<Vec<_>>();
    task::map(fetches, 2, async |(stream, part)| {
        transfer::fetch(&stream.url, &stream.headers, part, connections, progress).await
    })
    .await?;

    let output = directory.join(format!("media.{}", format.ext));
    match parts.as_slice() {
        [single] => tokio::fs::rename(single, &output).await?,
        [video, audio] => {
            progress.merging.store(true, Ordering::Relaxed);
            merge(video, audio, &output).await?;
            for part in &parts {
                tokio::fs::remove_file(part).await?;
            }
        }
        _ => return Err(laravel::Error::msg("Unexpected number of streams.")),
    }

    let size = tokio::fs::metadata(&output).await?.len();
    Ok((output, size))
}

/// Muxes separate video and audio tracks into one file without re-encoding.
async fn merge(video: &Path, audio: &Path, output: &Path) -> laravel::Result<()> {
    let ffmpeg = laravel::config().section::<Vault>().ffmpeg.clone();
    let mut args: Vec<String> = vec![
        ffmpeg,
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
    ];
    for input in [video, audio] {
        args.extend(["-i".into(), input.to_string_lossy().into_owned()]);
    }
    args.extend(["-map", "0:v:0", "-map", "1:a:0", "-c", "copy"].map(String::from));
    if output.extension().is_some_and(|ext| ext == "mp4") {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    args.push(output.to_string_lossy().into_owned());

    Process::new(args)
        .timeout(30.minutes())
        .run()
        .await?
        .ensure_successful()?;
    Ok(())
}

fn stream_ext<'a>(stream: &'a MediaStream, format: &'a MediaFormat) -> &'a str {
    stream.ext.as_deref().unwrap_or(&format.ext)
}

/// The stage a running probe last reported, if it's still running.
pub async fn stage(token: &str) -> laravel::Result<Option<String>> {
    cache::get(&stage_key(token)).await
}

fn key(id: &str) -> String {
    format!("probes:{id}")
}

fn stage_key(token: &str) -> String {
    format!("probe-progress:{token}")
}

impl From<MediaFormat> for Format {
    fn from(format: MediaFormat) -> Self {
        Self {
            engine: Some(if format.is_direct() { "rust-segmented" } else { "yt-dlp" }.to_owned()),
            id: format.id,
            kind: format.kind,
            label: format.label,
            height: format.height,
            fps: format.fps,
            ext: format.ext,
            vcodec: format.vcodec,
            acodec: format.acodec,
            filesize: format.filesize,
            filesize_estimated: format.filesize_estimated,
        }
    }
}
