use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Vault {
    /// Where encrypted files live, relative to the application's base path.
    #[env("VAULT_STORAGE", default = "storage/app/vault")]
    pub storage: String,

    #[env("VAULT_FFMPEG", default = "ffmpeg")]
    pub ffmpeg: String,

    #[env("VAULT_FFPROBE", default = "ffprobe")]
    pub ffprobe: String,

    /// The video downloader app that imports from the web go through.
    #[env("VAULT_DOWNLOADER_URL", default = "http://127.0.0.1:8000")]
    pub downloader_url: String,

    /// The downloader's `DOWNLOADER_API_TOKEN`. Imports are off without one.
    #[env("VAULT_DOWNLOADER_TOKEN")]
    pub downloader_token: Option<String>,

    /// Whether new media is tagged by the local model.
    #[env("VAULT_TAGGING", default = true)]
    pub tagging: bool,

    /// The Python interpreter and script of the local tagging model (see `analyzer/setup.sh`).
    /// Media isn't tagged automatically without both.
    #[env("VAULT_TAGGER_PYTHON", default = "analyzer/.venv/bin/python")]
    pub tagger_python: Option<String>,

    #[env("VAULT_TAGGER", default = "analyzer/tagger.py")]
    pub tagger: Option<String>,

    /// gallery-dl, which reads Instagram profiles, posts and reels.
    #[env("VAULT_GALLERY_DL", default = "analyzer/.venv/bin/gallery-dl")]
    pub gallery_dl: String,

    /// A Netscape cookies.txt of your own Instagram login. Instagram shows little to visitors
    /// who aren't signed in, so profiles usually need it.
    #[env("VAULT_INSTAGRAM_COOKIES")]
    pub instagram_cookies: Option<String>,

    /// The most posts one profile import takes.
    #[env("VAULT_INSTAGRAM_LIMIT", default = 60)]
    pub instagram_limit: u32,
}

impl Vault {
    /// The Instagram cookies file, when one is set.
    pub fn instagram_cookies(&self) -> Option<&str> {
        self.instagram_cookies
            .as_deref()
            .map(str::trim)
            .filter(|path| !path.is_empty())
    }

    pub fn downloader_token(&self) -> Option<&str> {
        self.downloader_token
            .as_deref()
            .map(str::trim)
            .filter(|token| !token.is_empty())
    }
}
