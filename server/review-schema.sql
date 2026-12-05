CREATE TABLE IF NOT EXISTS product_deletions(product_id TEXT PRIMARY KEY REFERENCES products(id),deleted_at TEXT NOT NULL,actor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS product_media(name TEXT PRIMARY KEY,mime TEXT NOT NULL,size INTEGER NOT NULL,created_at TEXT NOT NULL,actor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS product_images(
 product_id TEXT NOT NULL REFERENCES products(id),image TEXT NOT NULL,
 position INTEGER NOT NULL CHECK(position>=0 AND position<12),alt TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(product_id,image),UNIQUE(product_id,position)
);
CREATE TABLE IF NOT EXISTS notification_outbox(
 id TEXT PRIMARY KEY,event_key TEXT NOT NULL UNIQUE,kind TEXT NOT NULL,subject_id TEXT NOT NULL,
 recipient TEXT NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN('queued','sending','accepted','failed')),
 attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at INTEGER NOT NULL DEFAULT 0,
 last_error TEXT NOT NULL DEFAULT '',transport_id TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,accepted_at TEXT
);
CREATE INDEX IF NOT EXISTS outbox_pending ON notification_outbox(status,next_attempt_at);
CREATE TABLE IF NOT EXISTS product_storefront(
 product_id TEXT PRIMARY KEY REFERENCES products(id),
 jewelry_type TEXT NOT NULL CHECK(jewelry_type IN('ring','necklace','earrings','bracelet','pendant','other')),
 location_ids TEXT NOT NULL DEFAULT '[]',show_price INTEGER NOT NULL DEFAULT 1 CHECK(show_price IN(0,1))
);
