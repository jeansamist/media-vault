use laravel::http::sse::{Event, EventStream};
use laravel::prelude::*;

use crate::models::{InstagramImport, Media, Source};

pub async fn library() -> EventStream {
    EventStream::channel(async move |sender| {
        let mut previous = library_revision().await?;
        sender.send(Event::new("refresh", "connected")).await?;
        loop {
            laravel::task::sleep(2.seconds()).await;
            let current = library_revision().await?;
            if current != previous {
                sender.send(Event::new("refresh", "library changed")).await?;
                previous = current;
            }
        }
        #[allow(unreachable_code)]
        Ok(())
    })
}

pub async fn media(media: Media) -> EventStream {
    EventStream::channel(async move |sender| {
        let mut previous = media_revision(media.id).await?;
        sender.send(Event::new("refresh", "connected")).await?;
        loop {
            laravel::task::sleep(2.seconds()).await;
            let current = media_revision(media.id).await?;
            if current != previous {
                sender.send(Event::new("refresh", "media changed")).await?;
                let deleted = current.is_none();
                previous = current;
                if deleted {
                    break;
                }
            }
        }
        Ok(())
    })
}

pub async fn sources() -> EventStream {
    EventStream::channel(async move |sender| {
        let mut previous = sources_revision().await?;
        sender.send(Event::new("refresh", "connected")).await?;
        loop {
            laravel::task::sleep(2.seconds()).await;
            let current = sources_revision().await?;
            if current != previous {
                sender.send(Event::new("refresh", "sources changed")).await?;
                previous = current;
            }
        }
        #[allow(unreachable_code)]
        Ok(())
    })
}

async fn library_revision() -> laravel::Result<(u64, Option<String>)> {
    let count = Media::query().filter(Media::trashed_at.is_null()).count().await?;
    let latest = Media::query()
        .filter(Media::trashed_at.is_null())
        .order_by(Media::updated_at.desc())
        .first()
        .await?;
    Ok((count, latest.map(|media| format!("{:?}", media.updated_at))))
}

async fn media_revision(id: u64) -> laravel::Result<Option<String>> {
    Ok(Media::find(id)
        .await?
        .map(|media| format!("{:?}:{:?}:{:?}", media.updated_at, media.status, media.analysis)))
}

async fn sources_revision() -> laravel::Result<String> {
    let sources = Source::query().count().await?;
    let latest_source = Source::query().order_by(Source::updated_at.desc()).first().await?;
    let imports = InstagramImport::query().count().await?;
    let latest_import = InstagramImport::query()
        .order_by(InstagramImport::updated_at.desc())
        .first()
        .await?;
    Ok(format!(
        "{sources}:{:?}:{imports}:{:?}",
        latest_source.map(|source| source.updated_at),
        latest_import.map(|import| import.updated_at)
    ))
}
