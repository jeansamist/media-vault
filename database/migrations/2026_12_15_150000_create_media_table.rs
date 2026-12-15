use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("media", |table| {
            table.id();
            table.big_integer("folder_id").nullable().index();
            table.string("kind").length(16);
            table.string("status").length(16).default("processing");
            table.string("title").length(500);
            table.string("file_name").length(500);
            table.string("mime").length(128);
            table.big_integer("size").default(0);
            table.double("duration").nullable();
            table.integer("width").nullable();
            table.integer("height").nullable();
            table.json("tags").default("[]");
            table.text("source_url").nullable();
            table.text("sealed_key").nullable();
            table.text("thumbnail_key").nullable();
            table.text("vector_key").nullable();
            table.string("analysis").length(16).default("pending");
            table.big_integer("remote_id").nullable();
            table.big_integer("progress_bytes").default(0);
            table.big_integer("progress_total").nullable();
            table.text("error").nullable();
            table.timestamps();
            table.index(["kind", "created_at"]);
        })
        .await?;

    tx.schema()
        .create("media_views", |table| {
            table.id();
            table.big_integer("media_id").index();
            table.double("seconds").default(0);
            table.double("duration").nullable();
            table.boolean("skipped").default(false);
            table.string("surface").length(16).default("player");
            table.timestamps();
        })
        .await
}
