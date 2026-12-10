BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Keep minor units exactly representable in existing numeric JSON contracts.
-- All INT4 values already satisfy these upper bounds. Existing lower bounds,
-- nullability, foreign keys and historical JSON snapshots are preserved.
ALTER TABLE crm_sales.deals
    ALTER COLUMN amount_minor TYPE bigint,
    ADD CONSTRAINT deals_amount_safe_integer CHECK (amount_minor <= 9007199254740991);

ALTER TABLE crm_sales.commerce_catalog_items
    ALTER COLUMN base_price_minor TYPE bigint,
    ADD CONSTRAINT commerce_catalog_price_safe_integer CHECK (base_price_minor <= 9007199254740991);

ALTER TABLE crm_sales.commerce_deal_lines
    ALTER COLUMN unit_price_minor TYPE bigint,
    ALTER COLUMN discount_minor TYPE bigint,
    ALTER COLUMN total_minor TYPE bigint,
    ADD CONSTRAINT commerce_line_money_safe_integer CHECK (
        unit_price_minor <= 9007199254740991 AND discount_minor <= 9007199254740991 AND total_minor <= 9007199254740991
    );

ALTER TABLE crm_sales.commerce_payments
    ALTER COLUMN amount_minor TYPE bigint,
    ADD CONSTRAINT commerce_payment_amount_safe_integer CHECK (amount_minor <= 9007199254740991);
COMMIT;
