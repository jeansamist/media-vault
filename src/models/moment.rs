use laravel::model::model;
use laravel::time::Timestamp;

/// A stretch of a video the owner marked to replay on a loop.
#[model]
pub struct Moment {
    pub id: u64,
    pub media_id: u64,
    pub start_time: f64,
    pub end_time: f64,
    #[default]
    pub title: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// A clean-up suggestion the owner dismissed: `reason` is `skipped`, `broken` or `duplicate`.
#[model]
pub struct KeptItem {
    pub id: u64,
    pub media_id: u64,
    pub reason: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
