-- Stock Imports for Shop - 002: read a due date from the supplier's file.
--
-- "due_date_column" names the column of the stock file that says when a line
-- is next expected in. DueDate by default, because that is what the common
-- warehouse export calls it; a file without that column simply has no dates
-- read, and an owner can blank the setting to switch dates off altogether.
-- For each matched product with none in stock, shp_products.restock_expected_date
-- (shop migration 086) follows the file: the file's date, or cleared where it
-- gives none. A line that IS in stock clears the date, because suppliers date
-- their next delivery regardless and that is not a restock date.
--
-- Idempotent.

ALTER TABLE "stk_settings" ADD COLUMN IF NOT EXISTS "due_date_column" TEXT NOT NULL DEFAULT 'DueDate';
