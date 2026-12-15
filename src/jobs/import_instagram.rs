use std::path::{Path, PathBuf};

use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::process::Process;
use laravel::queue::{Queueable, job};
use serde::Deserialize;

use crate::config::vault::Vault;
use crate::models::{Folder, InstagramImport, RunStatus, SeenItem, User, storage};
use crate::services::ingest::{self, NewFile};

/// Pulls the pictures, posts and reels of an Instagram profile (or one post or reel) with
/// gallery-dl, then encrypts each one into Instagram › <username>.
#[derive(Queueable)]
pub struct ImportInstagram {
    pub import: InstagramImport,
}

#[job(name = "instagram.import", queue = "imports", timeout = 3.hours(), tries = 1)]
impl ImportInstagram {
    async fn handle(self) -> laravel::Result<()> {
        let import = self.import;
        let directory = storage().join("staging").join(format!("instagram-{}", import.id));

        let result = run(&import, &directory).await;
        let _ = tokio::fs::remove_dir_all(&directory).await;

        if let Err(error) = result {
            tracing::warn!(import = import.id, %error, "instagram import failed");
            update!(InstagramImport::query().filter(InstagramImport::id.eq(import.id)) {
                status: RunStatus::Failed,
                error: Some(error.to_string().chars().take(400).collect::<String>()),
            })
            .await?;
        }

        Ok(())
    }
}

/// What gallery-dl writes next to each file with `--write-metadata`.
#[derive(Debug, Default, Deserialize)]
struct Metadata {
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    shortcode: Option<String>,
    #[serde(default)]
    post_shortcode: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    num: Option<u32>,
}

async fn run(import: &InstagramImport, directory: &Path) -> laravel::Result<()> {
    let config = laravel::config().section::<Vault>().clone();
    let owner = User::owner().await?.or_abort(404)?;
    update!(InstagramImport::query().filter(InstagramImport::id.eq(import.id)) { status: RunStatus::Running }).await?;
    ingest::private_dir(directory).await?;

    let gallery_dl = laravel::config().app.base_path.join(&config.gallery_dl);
    let range = format!("1-{}", config.instagram_limit.max(1));
    let directory_arg = directory.to_string_lossy().into_owned();
    let mut command = vec![
        gallery_dl.to_string_lossy().into_owned(),
        "--write-metadata".into(),
        "--range".into(),
        range,
        "-D".into(),
        directory_arg,
        "-f".into(),
        "{shortcode}_{num}.{extension}".into(),
        // Profiles: posts and reels, not stories or highlights...
        "-o".into(),
        "extractor.instagram.include=posts,reels".into(),
    ];
    if let Some(cookies) = config.instagram_cookies() {
        command.extend([
            "--cookies".into(),
            laravel::config()
                .app
                .base_path
                .join(cookies)
                .to_string_lossy()
                .into_owned(),
        ]);
    }
    command.push(import.url.clone());

    let result = Process::new(command).timeout(2.hours()).run().await?;

    let files = media_files(directory).await?;
    let found = files.len() as u32;
    update!(InstagramImport::query().filter(InstagramImport::id.eq(import.id)) { found: found }).await?;

    if files.is_empty() {
        let reason = result
            .error_output()
            .lines()
            .rev()
            .find(|line| !line.trim().is_empty())
            .map(|line| line.trim().to_owned())
            .unwrap_or_else(|| "Nothing was found. Private profiles and most profiles need your Instagram cookies (VAULT_INSTAGRAM_COOKIES).".into());
        return Err(laravel::Error::msg(reason));
    }

    let instagram = Folder::for_site("instagram.com").await?;
    let mut imported = 0;
    let mut folder_id = import.folder_id;

    for file in files {
        let metadata = metadata_for(&file).await;
        let shortcode = metadata
            .post_shortcode
            .clone()
            .or(metadata.shortcode.clone())
            .unwrap_or_default();
        let post = format!("https://www.instagram.com/p/{shortcode}/");
        let item = format!("{post}#{}", metadata.num.unwrap_or(1));
        if SeenItem::seen(&item).await? {
            continue;
        }

        let folder = match folder_id {
            Some(id) => id,
            None => {
                let username = metadata.username.clone().unwrap_or_else(|| "instagram".into());
                let id = profile_folder(&instagram, &username).await?;
                folder_id = Some(id);
                id
            }
        };

        let caption = metadata.description.clone().unwrap_or_default();
        let title = caption
            .lines()
            .find(|line| !line.trim().is_empty())
            .map(str::trim)
            .unwrap_or("")
            .chars()
            .take(120)
            .collect::<String>();
        let title = if title.is_empty() {
            format!("@{} · {shortcode}", metadata.username.clone().unwrap_or_default())
        } else {
            title
        };
        let file_name = file
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();

        let added = ingest::add_file(
            NewFile {
                path: &file,
                title,
                file_name,
                folder_id: Some(folder),
                source_url: Some(post),
                tags: hashtags(&caption),
            },
            &owner.public_key,
        )
        .await?;
        SeenItem::remember(&item, None, added.as_ref().map(|media| media.id)).await?;
        if added.is_none() {
            continue;
        }

        imported += 1;
        update!(InstagramImport::query().filter(InstagramImport::id.eq(import.id)) { imported: imported }).await?;
    }

    update!(InstagramImport::query().filter(InstagramImport::id.eq(import.id)) {
        status: RunStatus::Done,
        folder_id: folder_id,
        error: None::<String>,
    })
    .await?;

    Ok(())
}

/// Instagram › <username>, found again by its `site` even after it's renamed or moved.
async fn profile_folder(instagram: &Folder, username: &str) -> laravel::Result<u64> {
    let site = format!("instagram.com/{}", username.to_lowercase());
    if let Some(folder) = Folder::query().filter(Folder::site.eq(&site)).first().await? {
        return Ok(folder.id);
    }

    Ok(create!(Folder {
        name: format!("@{username}"),
        parent_id: Some(instagram.id),
        site: Some(site)
    })
    .await?
    .id)
}

async fn media_files(directory: &Path) -> laravel::Result<Vec<PathBuf>> {
    let mut entries = tokio::fs::read_dir(directory).await?;
    let mut files = Vec::new();

    while let Some(entry) = entries.next_entry().await? {
        let path = entry.path();
        let extension = path
            .extension()
            .map(|extension| extension.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if matches!(
            extension.as_str(),
            "jpg" | "jpeg" | "png" | "webp" | "heic" | "mp4" | "mov" | "webm"
        ) {
            files.push(path);
        }
    }
    files.sort();

    Ok(files)
}

async fn metadata_for(file: &Path) -> Metadata {
    let path = PathBuf::from(format!("{}.json", file.to_string_lossy()));
    match tokio::fs::read(path).await {
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_default(),
        Err(_) => Metadata::default(),
    }
}

/// The hashtags of a caption, as tags.
pub fn hashtags(caption: &str) -> Vec<String> {
    caption
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter_map(|word| word.strip_prefix('#'))
        .map(|tag| {
            tag.trim_end_matches(|c: char| !c.is_alphanumeric() && c != '_')
                .to_owned()
        })
        .filter(|tag| !tag.is_empty())
        .take(15)
        .collect()
}
