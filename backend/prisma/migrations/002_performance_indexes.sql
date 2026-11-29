-- Partial B-tree index accelerating every-minute cron scans for expiring OPEN/EXTENDED pools
CREATE INDEX IF NOT EXISTS idx_order_pool_active_cutoff
  ON "OrderPool" ("cutoffAt" ASC)
  WHERE status IN ('OPEN', 'EXTENDED');

-- Composite spatial + status index for fast active pool lookups per commodity
CREATE INDEX IF NOT EXISTS idx_order_pool_commodity_active
  ON "OrderPool" ("commodityId", "cutoffAt")
  WHERE status IN ('OPEN', 'EXTENDED');

-- Partial index for pending QR delivery handoffs per kitchen
CREATE INDEX IF NOT EXISTS idx_suborder_kitchen_pending_delivery
  ON "SubOrder" ("kitchenId", "updatedAt" DESC)
  WHERE status IN ('LOCKED', 'OUT_FOR_DELIVERY');

-- Support fast wholesaler portal dispatch queue sorting
CREATE INDEX IF NOT EXISTS idx_consolidated_po_pending_dispatch
  ON "ConsolidatedPO" ("wholesalerId", "createdAt" DESC)
  WHERE "dispatchedAt" IS NULL;
