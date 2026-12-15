use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("media", |table| {
            table.timestamp("thumbnail_at").nullable();
            table.timestamp("elements_at").nullable();
            table.index(["updated_at"]);
            table.index(["trashed_at", "id"]);
        })
        .await?;

    tx.query("UPDATE media SET thumbnail_at = updated_at WHERE thumbnail_key IS NOT NULL")
        .statement()
        .await?;
    tx.query("UPDATE media SET elements_at = updated_at WHERE preview_key IS NOT NULL AND storyboard_key IS NOT NULL")
        .statement()
        .await?;
    Ok(())
}
