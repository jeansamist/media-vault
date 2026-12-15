use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    // Instagram profile, post and reel imports...
    tx.schema()
        .create("instagram_imports", |table| {
            table.id();
            table.text("url");
            table.string("status").length(16).default("queued");
            table.integer("found").default(0);
            table.integer("imported").default(0);
            table.big_integer("folder_id").nullable();
            table.text("error").nullable();
            table.timestamps();
        })
        .await?;

    // Websites checked every hour for new media...
    tx.schema()
        .create("sources", |table| {
            table.id();
            table.text("url");
            table.string("name").length(120);
            table.big_integer("folder_id").nullable();
            table.boolean("active").default(true);
            table.integer("max_pages").default(25);
            table.string("status").length(16).default("idle");
            table.timestamp("last_checked_at").nullable();
            table.integer("last_found").default(0);
            table.text("last_error").nullable();
            table.timestamps();
        })
        .await?;

    // Every media URL a source or import has already seen, so nothing downloads twice...
    tx.schema()
        .create("seen_items", |table| {
            table.id();
            table.big_integer("source_id").nullable().index();
            table.string("url_hash").length(64).unique();
            table.text("url");
            table.big_integer("media_id").nullable();
            table.timestamps();
        })
        .await
}
