use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    // Loops cut from a video: a start and an end the owner can replay...
    tx.schema()
        .create("moments", |table| {
            table.id();
            table.big_integer("media_id").index();
            table.double("start_time");
            table.double("end_time");
            table.string("title").length(200).default("");
            table.timestamps();
        })
        .await?;

    // Clean-up suggestions the owner chose to keep, so they stop coming back...
    tx.schema()
        .create("kept_items", |table| {
            table.id();
            table.big_integer("media_id");
            table.string("reason").length(16);
            table.timestamps();
            table.unique(["media_id", "reason"]);
        })
        .await
}
