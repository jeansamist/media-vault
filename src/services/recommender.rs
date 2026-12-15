//! Recommendations, computed locally from four signals:
//!
//! 1. Visual similarity: cosine similarity of CLIP embeddings of each item's frames or image.
//! 2. Tags and place: TF-IDF weighted tag overlap (rare shared tags count more than common
//!    ones), plus a nudge for the same folder and the same kind of media.
//! 3. Behaviour: every view becomes a weight (finished > half-watched > skipped, fading over
//!    two weeks), and an item's affinity is its weighted similarity to what was viewed.
//! 4. Freshness and variety: new items get a boost, items seen recently drop, and the final
//!    order uses maximal marginal relevance so near-duplicates don't line up back to back.
//!
//! Embeddings are decrypted with the unlocked key and cached only in memory.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use crate::models::{Media, MediaKind, MediaStatus, MediaView};
use crate::services::crypto::VaultSecret;
use crate::services::sealed_file;

static EMBEDDINGS: LazyLock<Mutex<HashMap<u64, Arc<Vec<f32>>>>> = LazyLock::new(Default::default);

/// Forgets every decrypted embedding, when the vault locks.
pub fn forget() {
    EMBEDDINGS.lock().expect("embeddings").clear();
}

/// What the recommender knows about one item.
struct Item {
    media: Media,
    embedding: Option<Arc<Vec<f32>>>,
    tags: Vec<(String, f32)>,
    norm: f32,
    age_days: f32,
}

/// The library prepared for scoring.
pub struct Catalog {
    items: Vec<Item>,
    index: HashMap<u64, usize>,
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

        let mut document_frequency: HashMap<&str, f32> = HashMap::new();
        for item in &media {
            for tag in item.tags.iter() {
                *document_frequency.entry(tag.as_str()).or_default() += 1.0;
            }
        }
        let total = media.len().max(1) as f32;
        let idf: HashMap<String, f32> = document_frequency
            .into_iter()
            .map(|(tag, frequency)| (tag.to_owned(), (1.0 + total / frequency).ln()))
            .collect();

        let mut items = Vec::with_capacity(media.len());
        for media in media {
            let embedding = embedding(secret, &media).await;
            let tags: Vec<(String, f32)> = media
                .tags
                .iter()
                .map(|tag| (tag.clone(), idf.get(tag).copied().unwrap_or(1.0)))
                .collect();
            let norm = tags.iter().map(|(_, weight)| weight * weight).sum::<f32>().sqrt();
            let age_days = ((now - media.created_at.as_second()).max(0) as f32) / 86_400.0;

            items.push(Item {
                media,
                embedding,
                tags,
                norm,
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
            // CLIP cosines between unrelated images sit around 0.4-0.5, so stretch the useful range...
            let cosine: f32 = x.iter().zip(y.iter()).map(|(x, y)| x * y).sum();
            score += 0.55 * ((cosine - 0.45) / 0.5).clamp(0.0, 1.0);
            weight += 0.55;
        }
        if a.norm > 0.0 && b.norm > 0.0 {
            let dot: f32 = a
                .tags
                .iter()
                .filter_map(|(tag, x)| b.tags.iter().find(|(other, _)| other == tag).map(|(_, y)| x * y))
                .sum();
            score += 0.30 * dot / (a.norm * b.norm);
        }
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

        self.diversify(candidates, limit, 0.8)
    }

    /// The vertical feed: what the owner is likely to enjoy, freshest first among equals,
    /// without items already seen in this scroll.
    pub fn feed(&self, views: &[MediaView], kinds: &[MediaKind], exclude: &[u64], limit: usize) -> Vec<Media> {
        let now = laravel::now().timestamp().as_second();
        let mut engagement: HashMap<usize, f32> = HashMap::new();
        let mut last_seen: HashMap<usize, f32> = HashMap::new();

        for view in views {
            let Some(&position) = self.index.get(&view.media_id) else {
                continue;
            };
            let age_days = ((now - view.created_at.as_second()).max(0) as f32) / 86_400.0;
            let completion = match view.duration.filter(|duration| *duration > 0.0) {
                Some(duration) => (view.seconds / duration).clamp(0.0, 1.0) as f32,
                // Images have no length: a few seconds of looking is full attention...
                None => (view.seconds / 4.0).clamp(0.0, 1.0) as f32,
            };
            let signal = if view.skipped || view.seconds < 1.5 {
                -0.5
            } else {
                0.25 + completion
            };

            *engagement.entry(position).or_default() += signal * (-age_days / 14.0).exp();
            let seen = last_seen.entry(position).or_insert(f32::MAX);
            *seen = seen.min(age_days);
        }
        let total_engagement: f32 = engagement.values().map(|weight| weight.abs()).sum();

        let candidates: Vec<(usize, f32)> = (0..self.items.len())
            .filter(|&position| {
                let media = &self.items[position].media;
                (kinds.is_empty() || kinds.contains(&media.kind))
                    && matches!(media.kind, MediaKind::Video | MediaKind::Image)
                    && !exclude.contains(&media.id)
            })
            .map(|position| {
                let affinity = if total_engagement > 0.0 {
                    engagement
                        .iter()
                        .map(|(&viewed, &weight)| weight * self.similarity(position, viewed))
                        .sum::<f32>()
                        / total_engagement
                } else {
                    0.0
                };
                let freshness = (-self.items[position].age_days / 30.0).exp();
                let novelty = match last_seen.get(&position) {
                    None => 1.0,
                    Some(&days) if days < 3.0 => 0.0,
                    Some(_) => 0.4,
                };
                // A little deterministic jitter keeps ties from always landing in the same order...
                let jitter = ((self.items[position].media.id.wrapping_mul(2_654_435_761) % 1000) as f32) / 50_000.0;

                (position, 0.55 * affinity + 0.25 * freshness + 0.20 * novelty + jitter)
            })
            .collect();

        self.diversify(candidates, limit, 0.75)
    }

    /// Maximal marginal relevance: repeatedly take the candidate with the best mix of its own
    /// score and dissimilarity to what's already been picked.
    fn diversify(&self, mut candidates: Vec<(usize, f32)>, limit: usize, relevance: f32) -> Vec<Media> {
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
            .into_iter()
            .map(|position| self.items[position].media.clone())
            .collect()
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
