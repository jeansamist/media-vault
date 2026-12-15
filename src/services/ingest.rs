//! Turns a plain file into vault media in two steps. Sealing encrypts the file right away so
//! it's playable; analysis runs later in a queued job to read its length and size, cut a
//! thumbnail and tag it. Both need only the vault's public key.

use rand_core::{OsRng, RngCore};
use std::path::Path;

use laravel::prelude::*;
use laravel::process::Process;
use serde::Deserialize;

use crate::config::vault::Vault;
use crate::models::{Media, MediaKind, clean_tags};
use crate::services::{crypto, sealed_file};

/// Creates a folder only this user can open. Plain copies wait in one while they're processed.
pub async fn private_dir(path: &Path) -> laravel::Result<()> {
    tokio::fs::create_dir_all(path).await?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700)).await?;
    }
    Ok(())
}

/// What sealing a plain file produced.
pub struct Sealed {
    pub size: u64,
    pub sealed_key: String,
    /// See [`fingerprint`].
    pub fingerprint: String,
}

/// Encrypts `plain` as `media`'s file under a fresh key. The same pass fingerprints the file,
/// and the media's progress shows how much is encrypted so far.
pub async fn seal(media: &Media, plain: &Path, public_key: &str) -> laravel::Result<Sealed> {
    use laravel::model::update;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU64, Ordering};

    private_dir(&crate::models::storage()).await?;

    let key = crypto::new_file_key();
    let total = tokio::fs::metadata(plain).await?.len();
    let progress = Arc::new(AtomicU64::new(0));
    let destination = media.sealed_path();
    let sealing = sealed_file::seal_and_hash(plain, &destination, &key, fingerprint_hasher(), progress.clone());
    tokio::pin!(sealing);

    let id = media.id;
    let sealed = loop {
        tokio::select! {
            sealed = &mut sealing => break sealed?,
            () = laravel::task::sleep(700.milliseconds()) => {
                let done = progress.load(Ordering::Relaxed);
                let _ = update!(Media::query().filter(Media::id.eq(id)) {
                    progress_bytes: done,
                    progress_total: Some(total),
                })
                .await;
            }
        }
    };

    Ok(Sealed {
        size: sealed.size,
        sealed_key: crypto::seal_file_key(public_key, &key)?,
        fingerprint: sealed.digest,
    })
}

/// A digest of the plain file, keyed with the app key: equal files match, but the digest alone
/// can't be checked against a known file by someone holding only the database. BLAKE3 keeps up
/// with encryption, where SHA-256 would cap sealing at about 100 MB/s on CPUs without SHA
/// instructions.
fn fingerprint_hasher() -> blake3::Hasher {
    let key = laravel::config().app.key.clone().unwrap_or_default();
    blake3::Hasher::new_keyed(&blake3::derive_key(
        "media-vault 2026 content fingerprint",
        key.as_bytes(),
    ))
}

/// The media already holding this exact file, if any.
pub async fn duplicate_of(fingerprint: &str) -> laravel::Result<Option<Media>> {
    use crate::models::MediaStatus;

    Media::query()
        .filter(Media::trashed_at.is_null())
        .filter(Media::content_hash.eq(fingerprint.to_owned()))
        .filter(Media::status.eq(MediaStatus::Ready))
        .first()
        .await
}

/// What analysis learned about a file.
#[derive(Debug, Default)]
pub struct Analysis {
    pub duration: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// The sealed key of the encrypted thumbnail, if one could be cut.
    pub thumbnail_key: Option<String>,
    pub preview_key: Option<String>,
    pub storyboard_key: Option<String>,
    /// The sealed key of the encrypted embedding, if the model ran.
    pub vector_key: Option<String>,
    pub tags: Vec<String>,
}

/// What the quick first pass learned: enough to show the media in the library.
pub struct Cover {
    pub duration: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub thumbnail_key: Option<String>,
}

/// Reads a file's size and length and seals a thumbnail: one probe and one seeked frame, so
/// it takes about a second whatever the file's length.
pub async fn cover(media: &Media, plain: &Path, public_key: &str) -> laravel::Result<Cover> {
    let config = laravel::config().section::<Vault>().clone();
    if !matches!(media.kind, MediaKind::Video | MediaKind::Image | MediaKind::Audio) {
        return Ok(Cover {
            duration: None,
            width: None,
            height: None,
            thumbnail_key: None,
        });
    }
    let info = match inspect(&config, plain).await {
        Ok(info) => info,
        Err(error) if media.kind == MediaKind::Video => return Err(error),
        Err(_) => Info::default(),
    };
    let thumbnail_key = match create_thumbnail(&config, plain, media.kind, info.duration).await {
        Some(bytes) => {
            let key = crypto::new_file_key();
            sealed_file::seal_bytes(&bytes, &media.thumbnail_path(), &key).await?;
            Some(crypto::seal_file_key(public_key, &key)?)
        }
        None if media.kind == MediaKind::Video => {
            return Err(laravel::Error::msg("Could not generate a video thumbnail."));
        }
        None => None,
    };
    Ok(Cover {
        duration: info.duration,
        width: info.width,
        height: info.height,
        thumbnail_key,
    })
}

/// Generates any missing encrypted visual elements, then optionally asks the local model for tags.
pub async fn analyze(media: &Media, plain: &Path, public_key: &str, tag: bool) -> laravel::Result<Analysis> {
    let config = laravel::config().section::<Vault>().clone();
    let visual = matches!(media.kind, MediaKind::Video | MediaKind::Image | MediaKind::Audio);

    let info = if visual {
        match inspect(&config, plain).await {
            Ok(info) => info,
            Err(error) if media.kind == MediaKind::Video => return Err(error),
            Err(_) => Info::default(),
        }
    } else {
        Info::default()
    };
    let thumbnail = if visual && media.thumbnail_key.is_none() {
        create_thumbnail(&config, plain, media.kind, info.duration).await
    } else {
        None
    };
    if media.kind == MediaKind::Video && media.thumbnail_key.is_none() && thumbnail.is_none() {
        return Err(laravel::Error::msg("Could not generate a video thumbnail."));
    }
    let wants = |key: &Option<String>| media.kind == MediaKind::Video && key.is_none();
    let duration = info.duration.filter(|duration| duration.is_finite() && *duration > 0.0);
    let (preview, storyboard) = match duration {
        Some(duration) => tokio::join!(
            async {
                match wants(&media.preview_key) {
                    true => video_preview(&config, plain, duration).await,
                    false => None,
                }
            },
            async {
                match wants(&media.storyboard_key) {
                    true => timeline_sprite(&config, plain, duration).await,
                    false => None,
                }
            },
        ),
        None => (None, None),
    };
    if wants(&media.preview_key) && preview.is_none() {
        return Err(laravel::Error::msg("Could not generate the hover preview."));
    }
    if wants(&media.storyboard_key) && storyboard.is_none() {
        return Err(laravel::Error::msg("Could not generate timeline preview images."));
    }
    let audio_thumbnail = if media.kind == MediaKind::Audio && tag {
        match &thumbnail {
            Some(bytes) => Some(bytes.clone()),
            None => create_thumbnail(&config, plain, media.kind, info.duration).await,
        }
    } else {
        None
    };
    let thumbnail_file = match &audio_thumbnail {
        Some(bytes) => {
            let path = media.staging_path().with_extension("jpg");
            tokio::fs::write(&path, bytes).await.ok().map(|_| path)
        }
        _ => None,
    };
    let source = thumbnail_file.as_deref().unwrap_or(plain);
    let tagged = match media.kind {
        MediaKind::Video | MediaKind::Image => model(&config, source, tag).await,
        MediaKind::Audio if thumbnail_file.is_some() => model(&config, source, tag).await,
        _ => None,
    };
    if let Some(path) = thumbnail_file {
        let _ = tokio::fs::remove_file(path).await;
    }
    let (tags, embedding) = tagged.map(|tagged| (tagged.tags, tagged.embedding)).unwrap_or_default();

    let vector_key = match embedding.len() {
        0 => None,
        _ => {
            let bytes: Vec<u8> = embedding.iter().flat_map(|value| value.to_le_bytes()).collect();
            let key = crypto::new_file_key();
            sealed_file::seal_bytes(&bytes, &media.vector_path(), &key).await?;
            Some(crypto::seal_file_key(public_key, &key)?)
        }
    };

    let thumbnail_key = match thumbnail {
        Some(bytes) => {
            let key = crypto::new_file_key();
            sealed_file::seal_bytes(&bytes, &media.thumbnail_path(), &key).await?;
            Some(crypto::seal_file_key(public_key, &key)?)
        }
        None => media.thumbnail_key.clone(),
    };

    let preview_key = match preview {
        Some(bytes) => {
            let key = crypto::new_file_key();
            sealed_file::seal_bytes(&bytes, &media.preview_path(), &key).await?;
            Some(crypto::seal_file_key(public_key, &key)?)
        }
        None => media.preview_key.clone(),
    };

    let storyboard_key = match storyboard {
        Some(bytes) => {
            let key = crypto::new_file_key();
            sealed_file::seal_bytes(&bytes, &media.storyboard_path(), &key).await?;
            Some(crypto::seal_file_key(public_key, &key)?)
        }
        None => media.storyboard_key.clone(),
    };

    Ok(Analysis {
        duration: info.duration,
        width: info.width,
        height: info.height,
        thumbnail_key,
        preview_key,
        storyboard_key,
        vector_key,
        tags,
    })
}

/// Creates a compact 5-by-4 JPEG sprite for seeking along a video's timeline. Each frame is
/// its own input seeked to its moment, so ffmpeg jumps between keyframes instead of decoding
/// the whole video.
async fn timeline_sprite(config: &Vault, path: &Path, duration: f64) -> Option<Vec<u8>> {
    const FRAMES: usize = 20;
    let moments = (0..FRAMES).map(|index| duration * (index as f64 + 0.5) / FRAMES as f64);

    let mut graph = String::new();
    for index in 0..FRAMES {
        graph.push_str(&format!(
            "[{index}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=160:90:force_original_aspect_ratio=decrease,pad=160:90:(ow-iw)/2:(oh-ih)/2,setsar=1[f{index}];"
        ));
    }
    for index in 0..FRAMES {
        graph.push_str(&format!("[f{index}]"));
    }
    graph.push_str(&format!("concat=n={FRAMES}:v=1:a=0,tile=5x4[out]"));

    let mut command = ffmpeg_with_inputs(config, path, moments.map(|moment| (moment, None)));
    command.extend(
        [
            "-filter_complex",
            &graph,
            "-map",
            "[out]",
            "-frames:v",
            "1",
            "-f",
            "image2pipe",
            "-c:v",
            "mjpeg",
            "-q:v",
            "5",
            "pipe:1",
        ]
        .map(String::from),
    );
    run_for_bytes(command, 3.minutes()).await
}

/// Makes a short silent MP4 from six clips at random points in the source video, played in a
/// loop on hover. Each clip is its own input seeked to its start, so nothing before it is
/// decoded.
async fn video_preview(config: &Vault, path: &Path, duration: f64) -> Option<Vec<u8>> {
    const CLIPS: usize = 6;
    const CLIP_SECONDS: f64 = 1.6;
    let mut starts = (0..CLIPS)
        .map(|_| {
            let sample = OsRng.next_u32() as f64 / u32::MAX as f64;
            sample * (duration - CLIP_SECONDS).max(0.0)
        })
        .collect::<Vec<_>>();
    starts.sort_by(f64::total_cmp);

    let mut graph = String::new();
    for index in 0..CLIPS {
        graph.push_str(&format!(
            "[{index}:v]setpts=PTS-STARTPTS,fps=24,scale='min(480,iw)':-2,setsar=1,format=yuv420p[o{index}];"
        ));
    }
    for index in 0..CLIPS {
        graph.push_str(&format!("[o{index}]"));
    }
    graph.push_str(&format!("concat=n={CLIPS}:v=1:a=0[out]"));

    // MP4 needs a seekable output to put its index first, so it goes through a file.
    let output = path.with_extension("preview.mp4");
    let mut command = ffmpeg_with_inputs(
        config,
        path,
        starts.into_iter().map(|start| (start, Some(CLIP_SECONDS))),
    );
    command.extend(
        [
            "-filter_complex",
            &graph,
            "-map",
            "[out]",
            "-an",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "27",
            "-profile:v",
            "main",
            "-movflags",
            "+faststart",
            "-threads",
            "2",
            "-y",
        ]
        .map(String::from),
    );
    command.push(output.to_string_lossy().into_owned());

    let made = Process::new(command)
        .timeout(3.minutes())
        .run()
        .await
        .ok()
        .is_some_and(|result| result.successful());
    let bytes = match made {
        true => tokio::fs::read(&output).await.ok().filter(|bytes| !bytes.is_empty()),
        false => None,
    };
    let _ = tokio::fs::remove_file(&output).await;
    bytes
}

/// An ffmpeg command line that opens `path` once per `(seek, length)`, each input-seeked.
fn ffmpeg_with_inputs(config: &Vault, path: &Path, inputs: impl Iterator<Item = (f64, Option<f64>)>) -> Vec<String> {
    let path = path.to_string_lossy().into_owned();
    let mut command = vec![config.ffmpeg.clone(), "-v".into(), "error".into()];
    for (seek, length) in inputs {
        command.extend(["-ss".into(), format!("{seek:.3}")]);
        if let Some(length) = length {
            command.extend(["-t".into(), format!("{length:.3}")]);
        }
        command.extend(["-an".into(), "-i".into(), path.clone()]);
    }
    command
}

async fn run_for_bytes(command: Vec<String>, timeout: laravel::time::Span) -> Option<Vec<u8>> {
    let result = Process::new(command).timeout(timeout).run().await.ok()?;
    let bytes = result.output_bytes().to_vec();
    (result.successful() && !bytes.is_empty()).then_some(bytes)
}

#[derive(Debug, Default)]
struct Info {
    duration: Option<f64>,
    width: Option<u32>,
    height: Option<u32>,
}

#[derive(Deserialize)]
struct Probe {
    #[serde(default)]
    streams: Vec<ProbeStream>,
    format: Option<ProbeFormat>,
}

#[derive(Deserialize)]
struct ProbeStream {
    codec_type: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
}

#[derive(Deserialize)]
struct ProbeFormat {
    duration: Option<String>,
}

async fn inspect(config: &Vault, path: &Path) -> laravel::Result<Info> {
    let path = path.to_string_lossy();
    let result = Process::new([
        config.ffprobe.as_str(),
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,width,height:format=duration",
        "-of",
        "json",
        path.as_ref(),
    ])
    .timeout(1.minutes())
    .run()
    .await?;

    let probe: Probe = serde_json::from_str(&result.output())?;
    let video = probe
        .streams
        .iter()
        .find(|stream| stream.codec_type.as_deref() == Some("video"));

    Ok(Info {
        duration: probe
            .format
            .and_then(|format| format.duration)
            .and_then(|duration| duration.parse().ok())
            .filter(|duration: &f64| duration.is_finite() && *duration > 0.0),
        width: video.and_then(|stream| stream.width),
        height: video.and_then(|stream| stream.height),
    })
}

/// A JPEG frame from a fifth of the way into a video, or a scaled-down image or cover art.
async fn create_thumbnail(config: &Vault, path: &Path, kind: MediaKind, duration: Option<f64>) -> Option<Vec<u8>> {
    let path = path.to_string_lossy();
    let offset = match (kind, duration) {
        (MediaKind::Video, Some(duration)) => format!("{:.2}", duration * 0.2),
        _ => "0".to_owned(),
    };

    let result = Process::new([
        config.ffmpeg.as_str(),
        "-v",
        "error",
        "-ss",
        offset.as_str(),
        "-i",
        path.as_ref(),
        "-frames:v",
        "1",
        "-vf",
        "scale='min(960,iw)':-2",
        "-f",
        "image2pipe",
        "-c:v",
        "mjpeg",
        "-q:v",
        "4",
        "pipe:1",
    ])
    .timeout(1.minutes())
    .run()
    .await
    .ok()?;

    let bytes = result.output_bytes().to_vec();
    (result.successful() && !bytes.is_empty()).then_some(bytes)
}

#[derive(Deserialize)]
struct Output {
    tags: Vec<Tag>,
    #[serde(default)]
    embedding: Vec<f32>,
}

/// What the local model saw.
struct Tagged {
    tags: Vec<String>,
    embedding: Vec<f32>,
}

#[derive(Deserialize)]
struct Tag {
    name: String,
}

/// Tags and an embedding from the local CLIP model, when it's set up. Never fails the analysis.
async fn model(config: &Vault, path: &Path, tag: bool) -> Option<Tagged> {
    if !tag {
        return None;
    }

    let (true, Some(python), Some(tagger)) = (
        config.tagging,
        config.tagger_python.as_deref(),
        config.tagger.as_deref(),
    ) else {
        return None;
    };
    if python.is_empty() || tagger.is_empty() {
        return None;
    }
    let base = &laravel::config().app.base_path;
    let (python, tagger) = (base.join(python), base.join(tagger));
    if !python.exists() || !tagger.exists() {
        return None;
    }

    let (python, tagger, path) = (
        python.to_string_lossy(),
        tagger.to_string_lossy(),
        path.to_string_lossy(),
    );
    let result = Process::new([python.as_ref(), "-I", tagger.as_ref(), "tag", path.as_ref()])
        .timeout(3.minutes())
        .run()
        .await;

    match result.map(|result| serde_json::from_str::<Output>(result.output().trim())) {
        Ok(Ok(output)) => Some(Tagged {
            tags: clean_tags(output.tags.into_iter().map(|tag| tag.name)),
            embedding: output.embedding,
        }),
        _ => {
            tracing::info!("tagging skipped: the model didn't answer");
            None
        }
    }
}

/// The content type for a file extension, for files whose bytes don't say.
pub fn mime_for_extension(extension: &str) -> &'static str {
    match extension.to_lowercase().as_str() {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "m4a" => "audio/mp4",
        "mp3" => "audio/mpeg",
        "ogg" | "opus" => "audio/ogg",
        "wav" => "audio/wav",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        _ => "application/octet-stream",
    }
}

/// Copies a plain file into the staging area that only the analysis job reads, readable by
/// this user alone.
pub async fn stage(plain: &Path, media: &Media) -> laravel::Result<()> {
    let staging = media.staging_path();
    private_dir(staging.parent().expect("staging directory")).await?;

    if tokio::fs::rename(plain, &staging).await.is_err() {
        tokio::fs::copy(plain, &staging).await?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(&staging, std::fs::Permissions::from_mode(0o600)).await?;
    }

    Ok(())
}

/// A plain file on disk that should become vault media.
pub struct NewFile<'a> {
    pub path: &'a Path,
    pub title: String,
    pub file_name: String,
    pub folder_id: Option<u64>,
    pub source_url: Option<String>,
    pub tags: Vec<String>,
}

/// Encrypts a file found by a crawl or an Instagram import, files it, and queues its analysis.
/// The plain file is moved into staging, then deleted by the analysis. A file the vault already
/// holds is dropped instead, and gives `None`.
pub async fn add_file(file: NewFile<'_>, public_key: &str) -> laravel::Result<Option<Media>> {
    use laravel::model::{create, update};

    use crate::jobs::GenerateMediaElements;
    use crate::models::MediaStatus;

    let extension = file
        .file_name
        .rsplit_once('.')
        .map(|(_, extension)| extension)
        .unwrap_or_default();
    let mime = mime_for_extension(extension);

    let mut media = create!(Media {
        folder_id: file.folder_id,
        kind: MediaKind::from_mime(mime),
        status: MediaStatus::Processing,
        title: file.title.chars().take(500).collect::<String>(),
        file_name: file.file_name.chars().take(500).collect::<String>(),
        mime: mime,
        duration: None::<f64>,
        width: None::<u32>,
        height: None::<u32>,
        tags: laravel::db::Json(clean_tags(&file.tags)),
        source_url: file.source_url,
        sealed_key: None::<String>,
        thumbnail_key: None::<String>,
        vector_key: None::<String>,
        remote_id: None::<u64>,
        progress_total: None::<u64>,
        error: None::<String>,
    })
    .await?;

    let sealed = match seal(&media, file.path, public_key).await {
        Ok(sealed) => sealed,
        Err(error) => {
            media.remove_files().await;
            media.delete().await?;
            return Err(error);
        }
    };
    if duplicate_of(&sealed.fingerprint).await?.is_some() {
        let _ = tokio::fs::remove_file(file.path).await;
        media.remove_files().await;
        media.delete().await?;
        return Ok(None);
    }
    stage(file.path, &media).await?;
    update!(media {
        status: MediaStatus::Ready,
        size: sealed.size,
        sealed_key: Some(sealed.sealed_key),
        content_hash: Some(sealed.fingerprint),
    })
    .await?;

    GenerateMediaElements { media: media.clone() }.dispatch().await?;
    Ok(Some(media))
}
