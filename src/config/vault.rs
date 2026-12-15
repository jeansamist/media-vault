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

    /// The Python interpreter that runs the link extractor (see `extractor/setup.sh`).
    #[env("VAULT_EXTRACTOR_PYTHON", default = "extractor/.venv/bin/python")]
    pub extractor_python: String,

    /// The extractor script, which reads pages and fetches what plain range requests can't.
    #[env("VAULT_EXTRACTOR", default = "extractor/extract.py")]
    pub extractor: String,

    /// Parallel connections per file when importing from a link.
    #[env("VAULT_IMPORT_CONNECTIONS", default = 16)]
    pub import_connections: usize,

    /// Allows links to private network addresses, for local testing only.
    #[env("VAULT_ALLOW_PRIVATE_HOSTS", default = false)]
    pub allow_private_hosts: bool,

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
}
