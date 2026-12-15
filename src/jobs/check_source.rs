use std::path::{Path, PathBuf};

use laravel::model::update;
use laravel::prelude::*;
use laravel::process::Process;
use laravel::queue::{Queueable, job};
use serde::Deserialize;

use crate::config::vault::Vault;
use crate::jobs::ImportMedia;
use crate::models::{Folder, Media, MediaKind, MediaStatus, RunStatus, SeenItem, Source, User, storage};
use crate::services::downloader;
use crate::services::ingest::{self, NewFile};

/// Crawls a watched website for pictures and videos it hasn't seen yet and imports them.
/// Plain files come straight from the crawler; players and streams go through the video
/// downloader.
#[derive(Queueable)]
pub struct CheckSource {
    pub source: Source,
}

#[job(name = "sources.check", queue = "imports", timeout = 2.hours(), tries = 1)]
impl CheckSource {
    async fn handle(self) -> laravel::Result<()> {
        let source = self.source;
        let directory = storage().join("staging").join(format!("source-{}", source.id));

        let result = check(&source, &directory).await;
        let _ = tokio::fs::remove_dir_all(&directory).await;

        let (status, found, error) = match result {
            Ok(found) => (RunStatus::Done, found, None),
            Err(error) => {
                tracing::warn!(source = source.id, %error, "source check failed");
                (
                    RunStatus::Failed,
                    0,
                    Some(error.to_string().chars().take(400).collect::<String>()),
                )
            }
        };
        update!(Source::query().filter(Source::id.eq(source.id)) {
            status: status,
            last_checked_at: laravel::now(),
            last_found: found,
            last_error: error,
        })
        .await?;

        Ok(())
    }
}

#[derive(Deserialize)]
struct Crawl {
    #[serde(default)]
    items: Vec<Found>,
    error: Option<String>,
}

#[derive(Deserialize)]
struct Found {
    kind: String,
    url: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    tags: Vec<String>,
    file: Option<String>,
}

async fn check(source: &Source, directory: &Path) -> laravel::Result<u32> {
    let config = laravel::config().section::<Vault>().clone();
    let owner = User::owner().await?.or_abort(404)?;
    update!(Source::query().filter(Source::id.eq(source.id)) { status: RunStatus::Running }).await?;
    ingest::private_dir(directory).await?;

    let seen: Vec<String> = SeenItem::query()
        .filter(SeenItem::source_id.eq(source.id))
        .get()
        .await?
        .into_iter()
        .map(|item| item.url)
        .collect();
    let seen_file = directory.join("seen.txt");
    tokio::fs::write(&seen_file, seen.join("\n")).await?;

    let base = &laravel::config().app.base_path;
    let python = base.join(config.tagger_python.as_deref().unwrap_or("analyzer/.venv/bin/python"));
    let crawler = base.join("analyzer/crawler.py");
    let out = directory.join("files");
    let max_pages = source.max_pages.clamp(1, 200).to_string();

    let result = Process::new([
        python.to_string_lossy().as_ref(),
        "-I",
        crawler.to_string_lossy().as_ref(),
        "crawl",
        source.url.as_str(),
        out.to_string_lossy().as_ref(),
        "--max-pages",
        max_pages.as_str(),
        "--seen",
        seen_file.to_string_lossy().as_ref(),
    ])
    .timeout(90.minutes())
    .run()
    .await?;

    let crawl: Crawl = serde_json::from_str(result.output().trim())
        .map_err(|_| laravel::Error::msg("The crawler stopped unexpectedly."))?;
    if let Some(error) = crawl.error {
        return Err(laravel::Error::msg(error));
    }

    let folder_id = match source.folder_id {
        Some(id) => Some(id),
        None => Some(Folder::for_site(&host_of(&source.url)).await?.id),
    };
    let mut found = 0;

    for item in crawl.items {
        if !SeenItem::remember(&item.url, Some(source.id), None).await? {
            continue;
        }

        let added = match (item.kind.as_str(), &item.file) {
            ("image" | "video", Some(file)) => {
                add_crawled(&item, &PathBuf::from(file), folder_id, &owner.public_key).await
            }
            ("video_page", _) if downloader::configured() => import_page(&item, folder_id).await,
            _ => Ok(false),
        };
        match added {
            Ok(true) => found += 1,
            Ok(false) => {}
            Err(error) => tracing::info!(url = item.url, %error, "skipped a crawled item"),
        }
    }

    Ok(found)
}

async fn add_crawled(item: &Found, file: &Path, folder_id: Option<u64>, public_key: &str) -> laravel::Result<bool> {
    let name = item
        .url
        .split(['?', '#'])
        .next()
        .and_then(|path| path.rsplit('/').next())
        .filter(|name| name.contains('.'))
        .map(str::to_owned)
        .unwrap_or_else(|| {
            file.file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default()
        });
    let title = if item.title.is_empty() {
        name.clone()
    } else {
        item.title.clone()
    };

    let added = ingest::add_file(
        NewFile {
            path: file,
            title,
            file_name: name,
            folder_id,
            source_url: Some(item.url.clone()),
            tags: item.tags.clone(),
        },
        public_key,
    )
    .await?;

    Ok(added.is_some())
}

/// A player or stream: reads it for its best video format, then imports it as is.
async fn import_page(item: &Found, folder_id: Option<u64>) -> laravel::Result<bool> {
    let Ok(probe) = downloader::probe(&item.url, None).await? else {
        return Ok(false);
    };
    let Some(format) = probe
        .formats
        .iter()
        .filter(|format| format.kind != "audio")
        .max_by_key(|format| (format.height, format.filesize))
    else {
        return Ok(false);
    };
    // Very short clips on a page are usually GIF-like loops or ads...
    if probe.duration.is_some_and(|duration| duration < 5.0) {
        return Ok(false);
    }

    let Ok((page_url, format)) = downloader::chosen(&probe.id, &format.id).await? else {
        return Ok(false);
    };
    let media = laravel::model::create!(Media {
        folder_id: folder_id,
        kind: MediaKind::Video,
        status: MediaStatus::Importing,
        title: probe.title.chars().take(500).collect::<String>(),
        file_name: "",
        mime: "video/mp4",
        duration: probe.duration,
        width: None::<u32>,
        height: format.height,
        tags: laravel::db::Json(crate::models::clean_tags(item.tags.iter().chain(probe.tags.iter()))),
        source_url: Some(page_url),
        sealed_key: None::<String>,
        thumbnail_key: None::<String>,
        vector_key: None::<String>,
        remote_id: None::<u64>,
        progress_total: format.filesize,
        error: None::<String>,
    })
    .await?;
    ImportMedia { media, format }.dispatch().await?;

    Ok(true)
}

pub fn host_of(url: &str) -> String {
    url.split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(url)
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default()
        .trim_start_matches("www.")
        .to_lowercase()
}
