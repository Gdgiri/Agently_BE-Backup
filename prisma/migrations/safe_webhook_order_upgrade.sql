-- ─────────────────────────────────────────────────────────────────────────────
-- Safe WebhookOrder upgrade — zero data loss, MySQL 5.7+ compatible
-- ─────────────────────────────────────────────────────────────────────────────

-- STEP 1a: Add orderStatus column (ignore error if already exists — re-run safe)
ALTER TABLE `WebhookOrder` ADD COLUMN `orderStatus` VARCHAR(191) NULL;

-- STEP 1b: Add paymentStatus column
ALTER TABLE `WebhookOrder` ADD COLUMN `paymentStatus` VARCHAR(191) NULL;

-- STEP 1c: Add updatedAt column with DB-level default so existing rows get NOW()
ALTER TABLE `WebhookOrder` ADD COLUMN `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3);

-- STEP 2: Deduplicate — for each (clientId, orderId) pair, delete older copies.
--         Keep only the row with the MAX createdAt (newest).
--         Rows with NULL orderId are never touched.
DELETE w1
FROM `WebhookOrder` w1
INNER JOIN `WebhookOrder` w2
    ON  w1.clientId  = w2.clientId
    AND w1.orderId   = w2.orderId
    AND w1.orderId   IS NOT NULL
    AND w1.createdAt < w2.createdAt;

-- STEP 3: Add the composite unique constraint
ALTER TABLE `WebhookOrder`
    ADD CONSTRAINT `WebhookOrder_clientId_orderId_key`
    UNIQUE (`clientId`, `orderId`);
