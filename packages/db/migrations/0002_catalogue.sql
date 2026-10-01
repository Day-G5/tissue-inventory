-- 0002_catalogue.sql
-- Extend the catalogue for a hygiene/tissue distributor: products are sold by
-- the BUNDLE, prices are VAT-tracked (7.5%), and we keep brand/code/barcode.
--
-- Pricing convention from this migration on:
--   products.sell_price_kobo  = BUNDLE price EX-VAT (the base for VAT math)
--   products.vat_rate_bps     = VAT rate in basis points (750 = 7.5%)
--   inclusive price           = sell_price_kobo + round(sell_price_kobo * bps/10000)
--   products.rsp_kobo         = recommended retail selling price (per single unit)
--   products.unit_in_bundle   = how many single units are in a bundle

ALTER TABLE products ADD COLUMN brand          TEXT;
ALTER TABLE products ADD COLUMN item_code      TEXT;
ALTER TABLE products ADD COLUMN barcode        TEXT;
ALTER TABLE products ADD COLUMN unit_in_bundle INTEGER;
ALTER TABLE products ADD COLUMN rsp_kobo       INTEGER;
ALTER TABLE products ADD COLUMN vat_rate_bps   INTEGER NOT NULL DEFAULT 750;

-- Orders carry the VAT breakdown; total_kobo stays the VAT-INCLUSIVE total.
ALTER TABLE orders ADD COLUMN subtotal_ex_vat_kobo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN vat_kobo             INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_products_brand   ON products (brand);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);
