ALTER TABLE "customers" ADD COLUMN "loyalty_stamps" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "sales" ADD COLUMN "loyalty_discount" DECIMAL NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN "receipt_profile" TEXT;

CREATE TABLE "loyalty_events" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "store_id" INTEGER NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "sale_id" INTEGER NOT NULL,
    "event_type" TEXT NOT NULL,
    "stamp_delta" INTEGER NOT NULL,
    "reward_amount" DECIMAL NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "loyalty_events_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "loyalty_events_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "loyalty_events_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "loyalty_events_sale_id_event_type_key" ON "loyalty_events"("sale_id", "event_type");
CREATE INDEX "loyalty_events_store_id_customer_id_created_at_idx" ON "loyalty_events"("store_id", "customer_id", "created_at");
