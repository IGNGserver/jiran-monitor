-- Scoped manual model pricing.
--
-- A manual rule can target a specific device, client and/or provider; empty
-- strings are wildcards. Existing rows keep their global meaning through the
-- empty-string defaults, so no data is rewritten or deleted.
--
-- InnoDB caps a utf8mb4 index key at 3072 bytes (768 characters on a 16KB page).
-- The four full column widths total 801 characters (255 + 191 + 100 + 255), so
-- the unique key indexes a 191-character prefix of `provider` (provider slugs
-- are normalized short identifiers); the remaining columns are indexed in full.
--
-- Restart-safe: MySQL offers no conditional ADD COLUMN or ADD INDEX, so each
-- column and index change is guarded through information_schema and a prepared
-- statement, matching 003/005/006.

SET @token_monitor_model_pricing_device_id_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'model_pricing'
    AND COLUMN_NAME = 'device_id'
);
SET @token_monitor_add_model_pricing_device_id = IF(
  @token_monitor_model_pricing_device_id_exists = 0,
  'ALTER TABLE `model_pricing` ADD COLUMN `device_id` VARCHAR(191) NOT NULL DEFAULT '''' AFTER `model`',
  'SELECT 1'
);
PREPARE token_monitor_model_pricing_device_id FROM @token_monitor_add_model_pricing_device_id;
EXECUTE token_monitor_model_pricing_device_id;
DEALLOCATE PREPARE token_monitor_model_pricing_device_id;

SET @token_monitor_model_pricing_client_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'model_pricing'
    AND COLUMN_NAME = 'client'
);
SET @token_monitor_add_model_pricing_client = IF(
  @token_monitor_model_pricing_client_exists = 0,
  'ALTER TABLE `model_pricing` ADD COLUMN `client` VARCHAR(100) NOT NULL DEFAULT '''' AFTER `device_id`',
  'SELECT 1'
);
PREPARE token_monitor_model_pricing_client FROM @token_monitor_add_model_pricing_client;
EXECUTE token_monitor_model_pricing_client;
DEALLOCATE PREPARE token_monitor_model_pricing_client;

SET @token_monitor_model_pricing_provider_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'model_pricing'
    AND COLUMN_NAME = 'provider'
);
SET @token_monitor_add_model_pricing_provider = IF(
  @token_monitor_model_pricing_provider_exists = 0,
  'ALTER TABLE `model_pricing` ADD COLUMN `provider` VARCHAR(255) NOT NULL DEFAULT '''' AFTER `client`',
  'SELECT 1'
);
PREPARE token_monitor_model_pricing_provider FROM @token_monitor_add_model_pricing_provider;
EXECUTE token_monitor_model_pricing_provider;
DEALLOCATE PREPARE token_monitor_model_pricing_provider;

SET @token_monitor_model_pricing_model_index_exists = (
  SELECT COUNT(*)
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'model_pricing'
    AND INDEX_NAME = 'uq_model_pricing_model'
);
SET @token_monitor_drop_model_pricing_model_index = IF(
  @token_monitor_model_pricing_model_index_exists > 0,
  'ALTER TABLE `model_pricing` DROP INDEX `uq_model_pricing_model`',
  'SELECT 1'
);
PREPARE token_monitor_model_pricing_model_index FROM @token_monitor_drop_model_pricing_model_index;
EXECUTE token_monitor_model_pricing_model_index;
DEALLOCATE PREPARE token_monitor_model_pricing_model_index;

SET @token_monitor_model_pricing_scope_index_exists = (
  SELECT COUNT(*)
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'model_pricing'
    AND INDEX_NAME = 'uq_model_pricing_scope'
);
SET @token_monitor_add_model_pricing_scope_index = IF(
  @token_monitor_model_pricing_scope_index_exists = 0,
  'ALTER TABLE `model_pricing` ADD UNIQUE KEY `uq_model_pricing_scope` (`model`, `device_id`, `client`, `provider`(191))',
  'SELECT 1'
);
PREPARE token_monitor_model_pricing_scope_index FROM @token_monitor_add_model_pricing_scope_index;
EXECUTE token_monitor_model_pricing_scope_index;
DEALLOCATE PREPARE token_monitor_model_pricing_scope_index;
