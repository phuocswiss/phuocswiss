CREATE TABLE IF NOT EXISTS network_partners (
 id TEXT PRIMARY KEY, user_id TEXT UNIQUE REFERENCES users(id), name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('dealer','vendor','both')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','suspended','rejected')),
 tier TEXT NOT NULL DEFAULT 'retail' CHECK(tier IN ('retail','trade','private')),
 region TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
 business_reference TEXT NOT NULL DEFAULT '', review_note TEXT NOT NULL DEFAULT '',
 supplier_party_id TEXT REFERENCES parties(id), customer_party_id TEXT REFERENCES parties(id),
 commission_bps INTEGER NOT NULL DEFAULT 1200 CHECK(commission_bps BETWEEN 0 AND 5000),
 version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS network_offers (
 id TEXT PRIMARY KEY, vendor_id TEXT REFERENCES network_partners(id), product_id TEXT REFERENCES products(id),
 location_id TEXT REFERENCES locations(id), title TEXT NOT NULL, category TEXT NOT NULL
 CHECK(category IN ('jewelry','diamond','gemstone','gold','silver','pearl')),
 material TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
 origin_type TEXT NOT NULL DEFAULT 'unknown', report_lab TEXT NOT NULL DEFAULT '', report_number TEXT NOT NULL DEFAULT '',
 weight_mg INTEGER NOT NULL DEFAULT 0 CHECK(weight_mg>=0), carat_milli INTEGER NOT NULL DEFAULT 0 CHECK(carat_milli>=0),
 purity INTEGER NOT NULL DEFAULT 0 CHECK(purity BETWEEN 0 AND 10000), provenance TEXT NOT NULL DEFAULT '',
 retail_price INTEGER NOT NULL CHECK(retail_price>0), trade_price INTEGER NOT NULL CHECK(trade_price>0),
 private_price INTEGER NOT NULL CHECK(private_price>0), min_quantity INTEGER NOT NULL DEFAULT 1 CHECK(min_quantity>0),
 stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0), reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND stock),
 lead_days INTEGER NOT NULL DEFAULT 2 CHECK(lead_days BETWEEN 0 AND 365),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','paused','rejected')),
 review_note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 CHECK((vendor_id IS NULL AND product_id IS NOT NULL AND location_id IS NOT NULL) OR vendor_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS network_offers_market ON network_offers(status,category,vendor_id);
CREATE TABLE IF NOT EXISTS network_orders (
 id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, buyer_id TEXT NOT NULL REFERENCES users(id),
 partner_id TEXT REFERENCES network_partners(id), party_id TEXT NOT NULL REFERENCES parties(id),
 tier TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested'
 CHECK(status IN ('requested','reserved','processing','completed','cancelled')),
 total INTEGER NOT NULL CHECK(total>0), address TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
 expires_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS network_groups (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES network_orders(id), vendor_id TEXT REFERENCES network_partners(id),
 location_id TEXT REFERENCES locations(id), document_id TEXT UNIQUE REFERENCES documents(id), seller_name TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','reserved','packed','shipped','delivered','cancelled')),
 total INTEGER NOT NULL CHECK(total>0), commission INTEGER NOT NULL DEFAULT 0 CHECK(commission>=0),
 paid INTEGER NOT NULL DEFAULT 0 CHECK(paid BETWEEN 0 AND total), payout INTEGER NOT NULL DEFAULT 0 CHECK(payout>=0),
 tracking TEXT NOT NULL DEFAULT '', delivery_reference TEXT NOT NULL DEFAULT '',
 dispute TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, CHECK(payout<=total-commission)
);
CREATE INDEX IF NOT EXISTS network_groups_vendor ON network_groups(vendor_id,order_id);
CREATE TABLE IF NOT EXISTS network_order_lines (
 id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES network_groups(id), offer_id TEXT NOT NULL REFERENCES network_offers(id),
 title TEXT NOT NULL, category TEXT NOT NULL, image TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
 unit_price INTEGER NOT NULL CHECK(unit_price>0), total INTEGER NOT NULL CHECK(total>0),
 offer_version INTEGER NOT NULL, commission_bps INTEGER NOT NULL CHECK(commission_bps BETWEEN 0 AND 5000), passport TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS network_money (
 id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES network_groups(id),
 kind TEXT NOT NULL CHECK(kind IN ('receipt','payout')), amount INTEGER NOT NULL CHECK(amount>0),
 reference TEXT NOT NULL UNIQUE, method TEXT NOT NULL CHECK(method IN ('cash','bank')),
 actor TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS network_money_no_update BEFORE UPDATE ON network_money BEGIN SELECT RAISE(ABORT,'Network money records are immutable'); END;
CREATE TRIGGER IF NOT EXISTS network_money_no_delete BEFORE DELETE ON network_money BEGIN SELECT RAISE(ABORT,'Network money records are immutable'); END;
