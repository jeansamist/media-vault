use std::path::Path;
use std::time::{Duration, SystemTime};

use crate::models::{Analysis, Media, storage};

/// Longer than any crawl or Instagram run may last (2 hours), so a live run's files are never touched.
const RUN_FOLDER_AGE: Duration = Duration::from_secs(3 * 60 * 60);
const FAILED_ANALYSIS_SOURCE_AGE: Duration = Duration::from_secs(24 * 60 * 60);

/// Removes plain copies and encrypted files nothing points at any more, so an interrupted job
/// can't leave a second copy of a file behind.
pub async fn sweep_storage() -> laravel::Result<()> {
    let root = storage();
    let mut removed = 0;

    if let Ok(mut entries) = tokio::fs::read_dir(root.join("staging")).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            let stale = match name.parse::<u64>() {
                // A plain copy outlives its use once analysis has finished, or its media is gone.
                Ok(id) => match Media::find(id).await? {
                    None => true,
                    Some(media) => match media.analysis {
                        Analysis::Done => true,
                        Analysis::Failed => older_than(&path, FAILED_ANALYSIS_SOURCE_AGE),
                        _ => false,
                    },
                },
                Err(_) => older_than(&path, RUN_FOLDER_AGE),
            };
            if stale {
                removed += remove(&path).await;
            }
        }
    }

    if let Ok(mut entries) = tokio::fs::read_dir(&root).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(id) = name.split('.').next().and_then(|id| id.parse::<u64>().ok()) else {
                continue;
            };
            if name.ends_with(".bin")
                && Media::find(id).await?.is_none()
                && older_than(&entry.path(), Duration::from_secs(3600))
            {
                removed += remove(&entry.path()).await;
            }
        }
    }

    if removed > 0 {
        tracing::info!(removed, "swept leftover files from the vault's storage");
    }
    Ok(())
}

fn older_than(path: &Path, age: Duration) -> bool {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .is_ok_and(|modified| SystemTime::now().duration_since(modified).unwrap_or_default() > age)
}

async fn remove(path: &Path) -> usize {
    let removed = if path.is_dir() {
        tokio::fs::remove_dir_all(path).await
    } else {
        tokio::fs::remove_file(path).await
    };
    usize::from(removed.is_ok())
}
