ALTER TABLE "inventory_movements" ADD COLUMN "idempotency_key" TEXT;

CREATE UNIQUE INDEX "inventory_movements_idempotency_key_key" ON "inventory_movements"("idempotency_key");
