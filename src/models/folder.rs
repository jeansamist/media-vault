use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

/// A folder of media. Folders nest; imports file themselves into a folder per site, which the
/// owner may rename or move anywhere, since it's found again by its `site` rather than its name.
#[model]
pub struct Folder {
    pub id: u64,
    pub name: String,
    pub parent_id: Option<u64>,
    pub site: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Folder {
    /// The folder imports from `host` go into, created the first time that site is used.
    pub async fn for_site(host: &str) -> laravel::Result<Folder> {
        let site = host.trim_start_matches("www.").to_lowercase();
        if let Some(folder) = Folder::query().filter(Folder::site.eq(&site)).first().await? {
            return Ok(folder);
        }

        create!(Folder {
            name: site_name(&site),
            parent_id: None::<u64>,
            site: Some(site)
        })
        .await
    }

    /// This folder and its parents, root first, for breadcrumbs.
    pub async fn trail(&self) -> laravel::Result<Vec<Folder>> {
        let mut trail = vec![self.clone()];
        let mut parent = self.parent_id;

        while let Some(id) = parent {
            let Some(folder) = Folder::find(id).await? else { break };
            if trail.iter().any(|seen| seen.id == folder.id) {
                break;
            }
            parent = folder.parent_id;
            trail.insert(0, folder);
        }

        Ok(trail)
    }

    /// Whether `other` is this folder or sits somewhere inside it.
    pub async fn contains(&self, other: u64) -> laravel::Result<bool> {
        let Some(folder) = Folder::find(other).await? else {
            return Ok(false);
        };

        Ok(folder.trail().await?.iter().any(|ancestor| ancestor.id == self.id))
    }
}

/// A readable name for a site: `youtube.com` becomes `YouTube`, `vimeo.com` becomes `Vimeo`.
pub fn site_name(site: &str) -> String {
    let known = [
        ("youtube.com", "YouTube"),
        ("youtu.be", "YouTube"),
        ("tiktok.com", "TikTok"),
        ("x.com", "X"),
        ("twitter.com", "X"),
    ];
    if let Some((_, name)) = known
        .iter()
        .find(|(host, _)| site == *host || site.ends_with(&format!(".{host}")))
    {
        return (*name).to_owned();
    }

    let parts: Vec<&str> = site.split('.').collect();
    let label = if parts.len() >= 2 { parts[parts.len() - 2] } else { site };
    let mut chars = label.chars();
    chars
        .next()
        .map(|first| first.to_uppercase().chain(chars).collect())
        .unwrap_or_else(|| site.to_owned())
}

#[factory(Folder)]
pub struct FolderFactory;

impl FolderFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Folder> {
        let _ = fake;
        create!(Folder {
            name: "Folder",
            parent_id: None::<u64>,
            site: None::<String>
        })
    }
}
