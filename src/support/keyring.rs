//! Unlocked vault secrets, held only in this server process's memory. The session carries a
//! random handle to one, never the secret itself, so a stolen session database or a restart
//! leaves nothing that can decrypt files.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use laravel::prelude::*;

use crate::services::crypto::VaultSecret;

const KEY: &str = "vault.handle";

static SECRETS: LazyLock<Mutex<HashMap<String, Arc<VaultSecret>>>> = LazyLock::new(Default::default);

/// Keeps `secret` for this session.
pub fn keep(session: &Session, secret: VaultSecret) {
    let handle = laravel::str::random(48);
    SECRETS
        .lock()
        .expect("keyring")
        .insert(handle.clone(), Arc::new(secret));
    session.put(KEY, &handle);
}

/// This session's unlocked secret, if it still has one.
pub fn current(session: &Session) -> Option<Arc<VaultSecret>> {
    let handle = session.get::<String>(KEY)?;
    SECRETS.lock().expect("keyring").get(&handle).cloned()
}

/// Forgets this session's secret, on logout.
pub fn forget(session: &Session) {
    if let Some(handle) = session.get::<String>(KEY) {
        SECRETS.lock().expect("keyring").remove(&handle);
    }
    session.forget(KEY);
    crate::services::recommender::forget();
}

/// Forgets every unlocked secret, so every session has to enter the password again.
pub fn forget_all() {
    SECRETS.lock().expect("keyring").clear();
    crate::services::recommender::forget();
}
