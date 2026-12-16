//! Recommendations, computed locally.
//!
//! - **Similarity** between two items mixes their CLIP embeddings (how they look), TF-IDF
//!   weighted tags (rare shared tags count more than common ones), the folder and the kind.
//! - **The feed** builds a taste profile from what was watched (finished pulls hard, skipped
//!   pushes away, both fading over three weeks) and scores every item against it once. Then it
//!   leans on freshness: never-seen items first, anything seen in the last day held back, seen
//!   items coming back slowly, newly added ones boosted. Every third slot is a discovery pick that
//!   ignores taste, and a little per-request randomness makes each visit a different lineup.
//!   Maximal marginal relevance keeps near-duplicates from lining up back to back.
//!
//! Embeddings are decrypted with the unlocked key and cached only in memory.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex};

use rand_core::{OsRng, RngCore};

use crate::models::{Media, MediaKind, MediaStatus, MediaView};
use crate::services::crypto::VaultSecret;
use crate::services::sealed_file;

static EMBEDDINGS: LazyLock<Mutex<HashMap<u64, Arc<Vec<f32>>>>> = LazyLock::new(Default::default);

/// Forgets every decrypted embedding, when the vault locks.
pub fn forget() {
    EMBEDDINGS.lock().expect("embeddings").clear();
}

/// How long a view keeps shaping taste: its weight halves about every two weeks.
const TASTE_DAYS: f32 = 21.0;
/// Anything seen more recently than this stays out of the feed while there's something else.
const RESTING_DAYS: f32 = 1.0;
/// Every this many slots, one goes to discovery: unseen or new, whatever the taste.
const DISCOVERY_EVERY: usize = 3;

/// What the recommender knows about one item.
struct Item {
    media: Media,
    embedding: Option<Arc<Vec<f32>>>,
    /// Tag ids with their TF-IDF weights, sorted by id, normalised to length 1.
    tags: Vec<(u32, f32)>,
    age_days: f32,
}

/// The library prepared for scoring.
pub struct Catalog {
    items: Vec<Item>,
    index: HashMap<u64, usize>,
}

/// What the owner's views say about their taste.
struct Taste {
    /// The weighted mean look of what they enjoyed, minus some of what they skipped.
    embedding: Option<Vec<f32>>,
    tags: HashMap<u32, f32>,
    tag_norm: f32,
    folders: HashMap<u64, f32>,
}

/// Per item: when it was last seen and how often, recently.
#[derive(Default, Clone, Copy)]
struct Seen {
    days_ago: f32,
    times: f32,
}

impl Catalog {
    /// Loads every ready item and its embedding.
    pub async fn load(secret: &VaultSecret) -> laravel::Result<Self> {
        let media = Media::query()
            .filter(Media::trashed_at.is_null())
            .filter(Media::status.eq(MediaStatus::Ready))
            .get()
            .await?;
        let now = laravel::now().timestamp().as_second();

        let mut ids: HashMap<String, u32> = HashMap::new();
        let mut frequency: Vec<f32> = Vec::new();
        for item in &media {
            for tag in item.tags.iter() {
                let next = ids.len() as u32;
                let id = *ids.entry(tag.clone()).or_insert(next);
                if id as usize == frequency.len() {
                    frequency.push(0.0);
                }
                frequency[id as usize] += 1.0;
            }
        }
        let total = media.len().max(1) as f32;

        let mut items = Vec::with_capacity(media.len());
        for media in media {
            let embedding = embedding(secret, &media).await;
            let mut tags: Vec<(u32, f32)> = media
                .tags
                .iter()
                .filter_map(|tag| ids.get(tag))
                .map(|&id| (id, (1.0 + total / frequency[id as usize]).ln()))
                .collect();
            tags.sort_unstable_by_key(|(id, _)| *id);
            tags.dedup_by_key(|(id, _)| *id);
            let norm = tags.iter().map(|(_, weight)| weight * weight).sum::<f32>().sqrt();
            if norm > 0.0 {
                tags.iter_mut().for_each(|(_, weight)| *weight /= norm);
            }
            let age_days = ((now - media.created_at.as_second()).max(0) as f32) / 86_400.0;

            items.push(Item {
                media,
                embedding,
                tags,
                age_days,
            });
        }

        let index = items
            .iter()
            .enumerate()
            .map(|(position, item)| (item.media.id, position))
            .collect();
        Ok(Self { items, index })
    }

    /// How alike two items are, from 0 to 1.
    fn similarity(&self, a: usize, b: usize) -> f32 {
        let (a, b) = (&self.items[a], &self.items[b]);
        let mut score = 0.0;
        let mut weight = 0.0;

        if let (Some(x), Some(y)) = (&a.embedding, &b.embedding) {
            score += 0.55 * look(dot(x, y));
            weight += 0.55;
        }
        score += 0.30 * tag_overlap(&a.tags, &b.tags);
        weight += 0.30;
        if a.media.folder_id.is_some() && a.media.folder_id == b.media.folder_id {
            score += 0.10;
        }
        weight += 0.10;
        if a.media.kind == b.media.kind {
            score += 0.05;
        }
        weight += 0.05;

        score / weight
    }

    /// The items most like `media`, varied so they aren't all the same shot.
    pub fn related(&self, media_id: u64, limit: usize) -> Vec<Media> {
        let Some(&anchor) = self.index.get(&media_id) else {
            return Vec::new();
        };

        let candidates: Vec<(usize, f32)> = (0..self.items.len())
            .filter(|&position| position != anchor)
            .map(|position| {
                let image_bonus = if self.items[position].media.kind == MediaKind::Image {
                    0.02
                } else {
                    0.0
                };
                (position, self.similarity(anchor, position) + image_bonus)
            })
            .collect();

        let picked = self.diversify(candidates, limit, 0.8);
        picked
            .into_iter()
            .map(|position| self.items[position].media.clone())
            .collect()
    }

    /// Groups of items that look the same: the same shot re-imported, re-encoded or trimmed.
    /// Each group starts with the copy worth keeping (sharpest, then largest).
    pub fn duplicates(&self, threshold: f32) -> Vec<Vec<Media>> {
        let mut parent: Vec<usize> = (0..self.items.len()).collect();
        fn root(parent: &mut [usize], mut at: usize) -> usize {
            while parent[at] != at {
                parent[at] = parent[parent[at]];
                at = parent[at];
            }
            at
        }

        let looks: Vec<(usize, &Item)> = self
            .items
            .iter()
            .enumerate()
            .filter(|(_, item)| item.embedding.is_some())
            .collect();
        for (i, &(a, first)) in looks.iter().enumerate() {
            for &(b, second) in &looks[i + 1..] {
                if first.media.kind != second.media.kind {
                    continue;
                }
                if let (Some(x), Some(y)) = (first.media.duration, second.media.duration)
                    && x.min(y) < x.max(y) * 0.5
                {
                    continue;
                }
                let (Some(x), Some(y)) = (&first.embedding, &second.embedding) else {
                    continue;
                };
                if dot(x, y) >= threshold {
                    let (ra, rb) = (root(&mut parent, a), root(&mut parent, b));
                    if ra != rb {
                        parent[rb] = ra;
                    }
                }
            }
        }

        let mut groups: HashMap<usize, Vec<Media>> = HashMap::new();
        for position in 0..self.items.len() {
            let at = root(&mut parent, position);
            groups.entry(at).or_default().push(self.items[position].media.clone());
        }
        let mut groups: Vec<Vec<Media>> = groups.into_values().filter(|group| group.len() > 1).collect();
        for group in &mut groups {
            group.sort_by_key(|media| {
                std::cmp::Reverse((
                    u64::from(media.width.unwrap_or(0)) * u64::from(media.height.unwrap_or(0)),
                    media.size,
                ))
            });
        }
        groups.sort_by_key(|group| std::cmp::Reverse(group.iter().map(|media| media.size).sum::<u64>()));
        groups
    }

    /// The vertical feed: fresh things the owner is likely to enjoy, a different lineup each
    /// time, without items already shown in this scroll.
    pub fn feed(&self, views: &[MediaView], kinds: &[MediaKind], exclude: &[u64], limit: usize) -> Vec<Media> {
        let mut random = Random::new();
        let (taste, seen) = self.taste(views);
        let exclude: HashSet<u64> = exclude.iter().copied().collect();

        let eligible: Vec<usize> = (0..self.items.len())
            .filter(|&position| {
                let media = &self.items[position].media;
                (kinds.is_empty() || kinds.contains(&media.kind))
                    && matches!(media.kind, MediaKind::Video | MediaKind::Image)
                    && !exclude.contains(&media.id)
            })
            .collect();
        // Seen in the last day: held back, unless that's all there is.
        let resting = |position: &usize| seen.get(position).is_some_and(|seen| seen.days_ago < RESTING_DAYS);
        let rested: Vec<usize> = eligible.iter().copied().filter(|position| !resting(position)).collect();
        let pool = if rested.len() >= limit { rested } else { eligible };

        // (position, liked score, discovery score)
        let scored: Vec<(usize, f32, f32)> = pool
            .into_iter()
            .map(|position| {
                let item = &self.items[position];
                let affinity = self.affinity(position, &taste);
                let freshness = (-item.age_days / 10.0).exp();
                let novelty = match seen.get(&position) {
                    None => 1.0,
                    // Comes back over a few weeks, and more slowly the more it's been seen.
                    Some(seen) => (1.0 - (-seen.days_ago / 14.0).exp()) / (1.0 + 0.6 * seen.times),
                };
                let liked = 0.45 * affinity + 0.20 * freshness + 0.35 * novelty + 0.12 * random.unit();
                let discovery = 0.55 * novelty + 0.30 * freshness + 0.15 * random.unit();
                (position, liked, discovery)
            })
            .collect();

        self.feed_order(scored, limit)
    }

    /// The taste profile and what was seen when, from the owner's views.
    fn taste(&self, views: &[MediaView]) -> (Taste, HashMap<usize, Seen>) {
        let now = laravel::now().timestamp().as_second();
        let mut weights: HashMap<usize, f32> = HashMap::new();
        let mut seen: HashMap<usize, Seen> = HashMap::new();

        for view in views {
            let Some(&position) = self.index.get(&view.media_id) else {
                continue;
            };
            let days_ago = ((now - view.created_at.as_second()).max(0) as f32) / 86_400.0;
            let completion = match view.duration.filter(|duration| *duration > 0.0) {
                Some(duration) => (view.seconds / duration).clamp(0.0, 1.0) as f32,
                // Images have no length: a few seconds of looking is full attention...
                None => (view.seconds / 4.0).clamp(0.0, 1.0) as f32,
            };
            let signal = if view.skipped || view.seconds < 1.5 {
                -0.6
            } else {
                0.2 + completion
            };
            *weights.entry(position).or_default() += signal * (-days_ago / TASTE_DAYS).exp();

            let entry = seen.entry(position).or_insert(Seen {
                days_ago: f32::MAX,
                times: 0.0,
            });
            entry.days_ago = entry.days_ago.min(days_ago);
            entry.times += (-days_ago / TASTE_DAYS).exp();
        }

        let mut embedding: Option<Vec<f32>> = None;
        let mut tags: HashMap<u32, f32> = HashMap::new();
        let mut folders: HashMap<u64, f32> = HashMap::new();
        for (&position, &weight) in &weights {
            let item = &self.items[position];
            // Skips push away, but less than enjoyment pulls.
            let weight = if weight < 0.0 { weight * 0.5 } else { weight };
            if let Some(vector) = &item.embedding {
                let sum = embedding.get_or_insert_with(|| vec![0.0; vector.len()]);
                if sum.len() == vector.len() {
                    sum.iter_mut()
                        .zip(vector.iter())
                        .for_each(|(total, value)| *total += weight * value);
                }
            }
            for &(tag, value) in &item.tags {
                *tags.entry(tag).or_default() += weight * value;
            }
            if let Some(folder) = item.media.folder_id {
                *folders.entry(folder).or_default() += weight;
            }
        }

        let embedding = embedding.and_then(|mut vector| {
            let norm = dot(&vector, &vector).sqrt();
            (norm > 0.0).then(|| {
                vector.iter_mut().for_each(|value| *value /= norm);
                vector
            })
        });
        let tag_norm = tags.values().map(|value| value * value).sum::<f32>().sqrt();
        let strongest = folders.values().map(|value| value.abs()).fold(0.0, f32::max);
        if strongest > 0.0 {
            folders.values_mut().for_each(|value| *value /= strongest);
        }

        (
            Taste {
                embedding,
                tags,
                tag_norm,
                folders,
            },
            seen,
        )
    }

    /// How well an item matches the taste profile, from 0 to 1.
    fn affinity(&self, position: usize, taste: &Taste) -> f32 {
        let item = &self.items[position];
        let mut score = 0.0;
        let mut weight = 0.0;

        if let (Some(profile), Some(vector)) = (&taste.embedding, &item.embedding)
            && profile.len() == vector.len()
        {
            // The profile is a mean, so its cosines run lower than two real images'.
            score += 0.6 * ((dot(profile, vector) - 0.2) / 0.5).clamp(0.0, 1.0);
            weight += 0.6;
        }
        if taste.tag_norm > 0.0 && !item.tags.is_empty() {
            let overlap: f32 = item
                .tags
                .iter()
                .filter_map(|(tag, value)| taste.tags.get(tag).map(|liked| liked * value))
                .sum();
            score += 0.3 * (overlap / taste.tag_norm).clamp(0.0, 1.0);
            weight += 0.3;
        }
        if !taste.folders.is_empty() {
            let folder = item
                .media
                .folder_id
                .and_then(|id| taste.folders.get(&id))
                .copied()
                .unwrap_or(0.0);
            score += 0.1 * folder.clamp(0.0, 1.0);
            weight += 0.1;
        }

        if weight > 0.0 { score / weight } else { 0.0 }
    }

    /// Maximal marginal relevance over the liked score, with every third slot taken by the best
    /// discovery pick instead.
    fn feed_order(&self, mut scored: Vec<(usize, f32, f32)>, limit: usize) -> Vec<Media> {
        let mut picked: Vec<usize> = Vec::new();

        while picked.len() < limit && !scored.is_empty() {
            let discovering = (picked.len() + 1) % DISCOVERY_EVERY == 0;
            // Only the strongest few are worth comparing against what's been picked.
            if discovering {
                scored.sort_by(|a, b| b.2.total_cmp(&a.2));
            } else {
                scored.sort_by(|a, b| b.1.total_cmp(&a.1));
            }
            let window = scored.len().min(limit * 4);

            let (best, _) = scored[..window]
                .iter()
                .enumerate()
                .map(|(slot, &(position, liked, discovery))| {
                    let redundancy = picked
                        .iter()
                        .map(|&chosen| self.similarity(position, chosen))
                        .fold(0.0, f32::max);
                    let relevance = if discovering { discovery } else { liked };
                    (slot, 0.72 * relevance - 0.28 * redundancy)
                })
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .expect("candidates");

            picked.push(scored.remove(best).0);
        }

        picked
            .into_iter()
            .map(|position| self.items[position].media.clone())
            .collect()
    }

    /// Maximal marginal relevance: repeatedly take the candidate with the best mix of its own
    /// score and dissimilarity to what's already been picked.
    fn diversify(&self, mut candidates: Vec<(usize, f32)>, limit: usize, relevance: f32) -> Vec<usize> {
        candidates.sort_by(|a, b| b.1.total_cmp(&a.1));
        candidates.truncate(limit * 6);

        let mut picked: Vec<usize> = Vec::new();
        while picked.len() < limit && !candidates.is_empty() {
            let (best, _) = candidates
                .iter()
                .enumerate()
                .map(|(slot, &(position, score))| {
                    let redundancy = picked
                        .iter()
                        .map(|&chosen| self.similarity(position, chosen))
                        .fold(0.0, f32::max);
                    (slot, relevance * score - (1.0 - relevance) * redundancy)
                })
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .expect("candidates");

            picked.push(candidates.remove(best).0);
        }

        picked
    }
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// CLIP cosines between unrelated images sit around 0.4-0.5, so stretch the useful range.
fn look(cosine: f32) -> f32 {
    ((cosine - 0.45) / 0.5).clamp(0.0, 1.0)
}

/// Cosine of two normalised, id-sorted tag lists, walked together.
fn tag_overlap(a: &[(u32, f32)], b: &[(u32, f32)]) -> f32 {
    let (mut i, mut j, mut sum) = (0, 0, 0.0);
    while i < a.len() && j < b.len() {
        match a[i].0.cmp(&b[j].0) {
            std::cmp::Ordering::Less => i += 1,
            std::cmp::Ordering::Greater => j += 1,
            std::cmp::Ordering::Equal => {
                sum += a[i].1 * b[j].1;
                i += 1;
                j += 1;
            }
        }
    }
    sum
}

/// A small, fast generator (splitmix64) seeded from the OS, for the feed's per-request shuffle.
struct Random(u64);

impl Random {
    fn new() -> Self {
        Self(OsRng.next_u64())
    }

    /// A number in `0..1`.
    fn unit(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^= z >> 31;
        (z >> 40) as f32 / (1u64 << 24) as f32
    }
}

async fn embedding(secret: &VaultSecret, media: &Media) -> Option<Arc<Vec<f32>>> {
    if let Some(cached) = EMBEDDINGS.lock().expect("embeddings").get(&media.id) {
        return Some(cached.clone());
    }

    let key = secret.open_file_key(media.vector_key.as_deref()?).ok()?;
    let bytes = sealed_file::open_bytes(&media.vector_path(), &key).await.ok()?;
    let vector: Vec<f32> = bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|chunk| f32::from_le_bytes(*chunk))
        .collect();
    let vector = Arc::new(vector);

    EMBEDDINGS.lock().expect("embeddings").insert(media.id, vector.clone());
    Some(vector)
}
