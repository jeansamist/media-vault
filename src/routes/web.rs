use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::{LimitUploads, Timeout};
use laravel::prelude::*;

use crate::http::handlers::{
    cleanup, feed, folders, imports, instagram_imports, kept_items, library, live_updates, media, media_elements,
    media_files, media_locations, media_previews, media_storyboards, media_streams, media_thumbnails, media_views,
    moments, passwords, probe_progress, probes, profiles, sessions, settings, setup, source_checks, sources, trash,
    trash_selections, uploads, wall,
};
use crate::http::middleware::ensure_unlocked;

pub fn routes(route: &mut Router) {
    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/setup", setup::create);
        route.post("/setup", setup::store);
        route.get("/login", sessions::create);
        route.post("/login", sessions::store);
    });

    route
        .middleware(Authenticate)
        .middleware(ensure_unlocked)
        .group(|route| {
            route.get("/", library::index);
            route.get("/library/more", library::more);
            route.get("/events/library", live_updates::library);
            route.get("/events/media/{media}", live_updates::media);
            route.get("/events/sources", live_updates::sources);
            route.get("/uploads", uploads::index);
            route.get("/trash", trash::index);
            route.post("/trash/bulk", trash::store);
            route.patch("/trash/selection", trash_selections::update);
            route.delete("/trash/selection", trash_selections::destroy);
            route.post("/trash/{media}/restore", trash::restore);
            route.delete("/trash/{media}", trash::destroy);
            route.delete("/session", sessions::destroy);

            route
                .post("/media", media::store)
                .middleware(LimitUploads::megabytes(16 * 1024))
                .middleware(Timeout::after(30.minutes()));
            route.get("/media/{media}", media::show);
            route.post("/media/{media}/elements", media_elements::store);
            route.patch("/media/{media}", media::update);
            route.delete("/media/{media}", media::destroy);
            route.get("/media/{media}/stream", media_streams::show);
            route.get("/media/{media}/file", media_files::show);
            route.get("/media/{media}/thumbnail", media_thumbnails::show);
            route.get("/media/{media}/preview", media_previews::show);
            route.get("/media/{media}/storyboard.vtt", media_storyboards::track);
            route.get("/media/{media}/storyboard", media_storyboards::image);
            route.put("/media/{media}/location", media_locations::update);
            route.post("/media/{media}/views", media_views::store);

            route.post("/media/{media}/moments", moments::store);
            route.get("/moments", moments::index);
            route.delete("/moments/{moment}", moments::destroy);
            route.get("/wall", wall::index);
            route.get("/clean", cleanup::index);
            route.post("/clean/kept", kept_items::store);

            route.get("/feed", feed::index);
            route.get("/feed/more", feed::more);

            route.get("/sources", sources::index);
            route.post("/sources", sources::store);
            route.patch("/sources/{source}", sources::update);
            route.delete("/sources/{source}", sources::destroy);
            route.post("/sources/{source}/checks", source_checks::store);
            route.post("/instagram-imports", instagram_imports::store);

            route.post("/folders", folders::store);
            route.patch("/folders/{folder}", folders::update);
            route.delete("/folders/{folder}", folders::destroy);

            route.post("/probes", probes::store).middleware(Timeout::none());
            route.get("/imports/new", imports::create);
            route.post("/imports", imports::store);
            route.get("/probe-progress/{token}", probe_progress::show);

            route.get("/settings", settings::edit);
            route.put("/settings/profile", profiles::update);
            route.put("/settings/password", passwords::update);
        });

    route.fallback(async || laravel::abort(404));
}
