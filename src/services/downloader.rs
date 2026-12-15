//! The companion video downloader's API, which fetches pages and videos for imports.

use laravel::http::client::{self, PendingRequest};
use laravel::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::config::vault::Vault;

/// The downloader isn't configured, or answered with something other than what was asked.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct DownloaderUnavailable(pub String);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Probe {
    pub id: String,
    pub url: String,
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

#[derive(Clone, Debug, Deserialize)]
pub struct RemoteDownload {
    pub id: u64,
    pub status: String,
    #[serde(default)]
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub file_name: Option<String>,
    pub format_ext: Option<String>,
    pub error: Option<String>,
}

/// Whether imports can reach the downloader at all.
pub fn configured() -> bool {
    laravel::config().section::<Vault>().downloader_token().is_some()
}

/// Asks the downloader which formats a page offers.
pub async fn probe(url: &str) -> laravel::Result<Result<Probe, String>> {
    let response = api()?
        .post("/api/v1/probes")
        .json(json!({ "url": url }))
        // Some pages take minutes to read; the probe has no limit of its own.
        .timeout(24.hours())
        .await?;

    if response.status() == 422 {
        return Ok(Err(first_error(
            &response.json::<serde_json::Value>().unwrap_or_default(),
        )));
    }

    Ok(Ok(successful(response)?.json()?))
}

/// Starts downloading one of a probe's formats on the downloader's server.
pub async fn start(probe_id: &str, format_id: &str) -> laravel::Result<Result<RemoteDownload, String>> {
    let response = api()?
        .post("/api/v1/downloads")
        .json(json!({ "probe_id": probe_id, "format_id": format_id }))
        .await?;

    if response.status() == 422 {
        return Ok(Err(first_error(
            &response.json::<serde_json::Value>().unwrap_or_default(),
        )));
    }

    Ok(Ok(successful(response)?.json()?))
}

pub async fn status(id: u64) -> laravel::Result<RemoteDownload> {
    Ok(successful(api()?.get(format!("/api/v1/downloads/{id}")).await?)?.json()?)
}

/// The finished file, streamed.
pub async fn file(id: u64) -> laravel::Result<client::StreamedResponse> {
    Ok(api()?
        .get(format!("/api/v1/downloads/{id}/file"))
        .timeout(5.minutes())
        .ensure_successful()
        .stream()
        .await?)
}

/// Removes the download from the downloader once the vault has its own encrypted copy.
pub async fn forget(id: u64) -> laravel::Result<()> {
    api()?.delete(format!("/api/v1/downloads/{id}")).await?;
    Ok(())
}

fn api() -> laravel::Result<PendingRequest> {
    let config = laravel::config().section::<Vault>().clone();
    let Some(token) = config.downloader_token() else {
        return Err(DownloaderUnavailable(
            "Imports are off: set VAULT_DOWNLOADER_TOKEN to the downloader's API token.".into(),
        )
        .into());
    };

    Ok(client::base_url(config.downloader_url.trim_end_matches('/'))
        .token(token)
        .accept_json())
}

fn successful(response: client::Response) -> laravel::Result<client::Response> {
    if response.status() == 401 || response.status() == 404 && response.text().contains("Unauthenticated") {
        return Err(DownloaderUnavailable("The downloader rejected the vault's API token.".into()).into());
    }
    if !response.successful() {
        return Err(DownloaderUnavailable(format!(
            "The downloader answered with HTTP {}.",
            response.status().as_u16()
        ))
        .into());
    }

    Ok(response)
}

fn first_error(body: &serde_json::Value) -> String {
    body.get("errors")
        .and_then(|errors| errors.as_object())
        .and_then(|errors| errors.values().next())
        .and_then(|messages| messages.get(0))
        .and_then(|message| message.as_str())
        .or_else(|| body.get("message").and_then(|message| message.as_str()))
        .unwrap_or("The downloader couldn't read this link.")
        .to_owned()
}
