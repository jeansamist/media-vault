use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("folders", |table| {
            table.id();
            table.string("name").length(120);
            table.big_integer("parent_id").nullable().index();
            table.string("site").length(255).nullable().unique();
            table.timestamps();
        })
        .await
}
