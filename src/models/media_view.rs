use laravel::model::model;
use laravel::time::Timestamp;

/// One time the owner looked at something: how long, out of how long, and whether they
/// scrolled past it. The recommender learns what to show from these.
#[model]
pub struct MediaView {
    pub id: u64,
    pub media_id: u64,
    #[default]
    pub seconds: f64,
    pub duration: Option<f64>,
    #[default]
    pub skipped: bool,
    #[default]
    pub surface: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
