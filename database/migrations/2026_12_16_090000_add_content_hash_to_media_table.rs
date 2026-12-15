use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("media", |table| {
            table.string("content_hash").length(64).nullable();
            table.index("content_hash");
        })
        .await
}
