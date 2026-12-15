# Media Vault

A private, single-user library for videos, photos and files. Everything it stores is encrypted
with a key only your password unlocks. It recommends what to watch, keeps a vertical feed,
watches websites for new media every hour, imports Instagram profiles, and imports any video link
through the companion [video downloader](#the-video-downloader).

## Requirements

Rust, Node.js, Python 3, `ffmpeg`/`ffprobe` and `curl` (macOS: `brew install ffmpeg`). The
downloader also needs `yt-dlp`.

## Get started

```bash
git clone --recurse-submodules https://github.com/jeansamist/media-vault.git  # with the downloader
# or: git clone https://github.com/jeansamist/media-vault.git                   # vault only; add the downloader later

npm run setup      # both apps: .env, keys, packages, databases, Python tools, shared API token
npm run dev:all    # vault on http://localhost:8001, downloader on http://localhost:8000
```

The first visit asks for your profile name and password. There's only one profile.

| Command                     | What it does                                                                 |
| --------------------------- | ---------------------------------------------------------------------------- |
| `npm run setup`             | One-time setup of the vault and, if present, the downloader. Safe to re-run. |
| `npm run dev:all`           | Runs both apps (or the vault alone if the downloader isn't there).           |
| `npm run dev`               | Runs the vault only.                                                         |
| `npm run downloader:init`   | Fetches the downloader submodule into `video-downloader/`.                   |
| `npm run downloader:update` | Updates the downloader to its latest commit.                                 |

## The video downloader

The downloader is an optional git submodule in `video-downloader/`. Without it the vault works,
but importing from links and the video players found by website checks are off. To use a copy
elsewhere, set `DOWNLOADER_DIR` for the scripts and `VAULT_DOWNLOADER_URL` /
`VAULT_DOWNLOADER_TOKEN` in `.env`.

## Privacy and storage

- **Encryption** – each file has its own random key, sealed to the vault's public key; the private
  key is unlocked by your password (Argon2id) and kept only in memory, so a restart locks the
  vault. Files, thumbnails and tagging data are all encrypted at rest (XChaCha20-Poly1305).
- **Plain copies** – a file is unencrypted only while it's being processed: in the downloader's
  private transfer folder until the vault has sealed it (seconds), and in the vault's private
  staging folder until its thumbnail and tags are made. An hourly sweep removes any leftover.
- **Original quality** – files are stored exactly as downloaded, never compressed or resized.
- **No duplicates** – the same file (by keyed fingerprint) is only ever stored once, whether it
  comes from an upload, a link, a website check or Instagram.

## Development

`cargo test`, `cargo clippy --all-targets`, `npm run types:check`, `npm run check`.
