#![allow(dead_code)]

use laravel::testing::prelude::*;

pub const PASSWORD: &str = "correct horse battery";

/// Runs first-run setup and returns the response whose cookies carry the unlocked session.
pub async fn unlocked(app: &Application) -> laravel::testing::TestResponse {
    let response = app
        .post("/setup")
        .form([
            ("name", "Ada"),
            ("password", PASSWORD),
            ("password_confirmation", PASSWORD),
        ])
        .await;
    response.assert_redirect_to("/");
    response
}

/// A fake ffprobe answer for a 10-second 1280x720 video.
pub fn ffprobe_output() -> String {
    json!({
        "streams": [{ "codec_type": "video", "width": 1280, "height": 720 }, { "codec_type": "audio" }],
        "format": { "duration": "10.000000" },
    })
    .to_string()
}
