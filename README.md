# Media Vault

A private, single-user library for videos, photos and files. Everything it stores is encrypted
with a key only your password unlocks. It recommends what to watch, keeps a vertical feed,
watches websites for new media every hour, imports Instagram profiles, and imports any video link
with its built-in [link importer](#importing-from-links).

## Requirements

Rust, Node.js, Python 3, `ffmpeg`/`ffprobe`, `yt-dlp` and `curl` (macOS: `brew install ffmpeg yt-dlp`).

## Get started

```bash
git clone https://github.com/jeansamist/media-vault.git

npm run setup      # .env, keys, packages, database, Python tools (tagger and link extractor)
npm run dev:all    # migrates, then runs the vault on http://localhost:8001
```

The first visit asks for your profile name and password. There's only one profile.

| Command           | What it does                                        |
| ----------------- | --------------------------------------------------- |
| `npm run setup`   | One-time setup. Safe to re-run.                     |
| `npm run dev:all` | Applies new migrations, then runs the vault.        |
| `npm run dev`     | Runs the vault without migrating first.             |

## On your phone

```bash
npm run hotspot -- start   # this Mac broadcasts "MediaVault", password 12345678 (asks for sudo)
npm run dev:phone          # runs the vault for the network too and prints the address to open
npm run hotspot -- stop    # turns the hotspot off and restores your sharing settings
```

With a cable in the USB LAN adapter (or an iPhone over USB) the hotspot shares its internet;
without one it's an offline, local network: no internet, but your phone reaches the vault. Change the name or
password with `HOTSPOT_NAME` / `HOTSPOT_PASSWORD`, and the shared link with `HOTSPOT_SOURCE`.
On a Wi-Fi network both devices already share, `npm run dev:phone` alone is enough.

## Importing from links

The vault reads pages and downloads videos itself. `extractor/extract.py` finds the formats a
page offers (yt-dlp's site extractors, the page's own markup, or a headless browser that clicks
play); plain files are then fetched with parallel range requests, and anything else (HLS/DASH,
separate tracks) through yt-dlp. `bash extractor/setup.sh` installs its Python environment with
the headless browser; without it, imports from links are off.

## Privacy and storage

- **Encryption** – each file has its own random key, sealed to the vault's public key; the private
  key is unlocked by your password (Argon2id) and kept only in memory, so a restart locks the
  vault. Files, thumbnails and tagging data are all encrypted at rest (XChaCha20-Poly1305).
- **Plain copies** – a file is unencrypted only while it's being processed: in the vault's private
  staging folder while it downloads and until its thumbnail and tags are made. An hourly sweep
  removes any leftover.
- **Original quality** – files are stored exactly as downloaded, never compressed or resized.
- **No duplicates** – the same file (by keyed fingerprint) is only ever stored once, whether it
  comes from an upload, a link, a website check or Instagram.

## Development

`cargo test`, `cargo clippy --all-targets`, `npm run types:check`, `npm run check`.
