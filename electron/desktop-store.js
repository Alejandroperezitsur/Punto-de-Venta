const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

async function openDesktopStore(resources, userData) {
  const serverDir = path.join(resources, 'desktop-server');
  const dbFile = path.join(userData,'pos.sqlite');
  const keyFile = path.join(userData,'session.key');
  fs.mkdirSync(userData,{recursive:true});
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(48).toString('hex'), {flag:'wx',mode:0o600});
  process.env.JWT_SECRET = fs.readFileSync(keyFile,'utf8').trim();
  process.env.DATABASE_URL = 'file:' + dbFile.replaceAll('\\','/');
  process.env.NODE_ENV = 'production';
  process.env.POS_BACKUP_DIR = path.join(userData,'backups');
  const db = require(path.join(serverDir,'dist','db'));
  await db.$connect();
  const tables = await db.$queryRawUnsafe("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
  if (!tables.length) {
    const sql=fs.readFileSync(path.join(serverDir,'schema.sql'),'utf8').replace(/^--.*$/gm,'');
    const statements=sql.split(';').map(s=>s.trim()).filter(Boolean);
    await db.$transaction(async tx=>{
      for(const statement of statements) await tx.$executeRawUnsafe(statement);
    });
  }
  const movementColumns = await db.$queryRawUnsafe("PRAGMA table_info('inventory_movements')");
  if (movementColumns.length && !movementColumns.some(column => column.name === 'idempotency_key')) {
    await db.$executeRawUnsafe('ALTER TABLE "inventory_movements" ADD COLUMN "idempotency_key" TEXT');
  }
  if (movementColumns.length) {
    await db.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS "inventory_movements_idempotency_key_key" ON "inventory_movements"("idempotency_key")');
  }
  const customerColumns = await db.$queryRawUnsafe("PRAGMA table_info('customers')");
  if (customerColumns.length && !customerColumns.some(column => column.name === 'loyalty_stamps')) {
    await db.$executeRawUnsafe('ALTER TABLE "customers" ADD COLUMN "loyalty_stamps" INTEGER NOT NULL DEFAULT 0');
  }
  const saleColumns = await db.$queryRawUnsafe("PRAGMA table_info('sales')");
  if (saleColumns.length && !saleColumns.some(column => column.name === 'loyalty_discount')) {
    await db.$executeRawUnsafe('ALTER TABLE "sales" ADD COLUMN "loyalty_discount" DECIMAL NOT NULL DEFAULT 0');
  }
  if (saleColumns.length && !saleColumns.some(column => column.name === 'receipt_profile')) {
    await db.$executeRawUnsafe('ALTER TABLE "sales" ADD COLUMN "receipt_profile" TEXT');
  }
  if (customerColumns.length && saleColumns.length) {
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "loyalty_events" (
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
    )`);
    await db.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_events_sale_id_event_type_key" ON "loyalty_events"("sale_id", "event_type")');
    await db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "loyalty_events_store_id_customer_id_created_at_idx" ON "loyalty_events"("store_id", "customer_id", "created_at")');
  }
  const hasOwner=()=>db.userStore.count({where:{store_id:1,role:'admin',user:{active:1}}});
  return {
    hasOwner,
    async setup(username,password) {
      if (await hasOwner()) throw new Error('La tienda ya tiene administrador.');
      const { initializeStore }=require(path.join(serverDir,'dist','seed'));
      await initializeStore(username,password);
    },
    async listen(frontend) {
      const {startServer}=require(path.join(serverDir,'dist','index'));
      const portFile = path.join(userData, 'register-port');
      const port = fs.existsSync(portFile) ? Number(fs.readFileSync(portFile, 'utf8')) : 0;
      const server=await startServer({port,host:'127.0.0.1',frontend});
      if (!port) fs.writeFileSync(portFile, String(server.address().port), {mode:0o600});
      return {server,url:'http://127.0.0.1:'+server.address().port};
    },
    close:()=>db.$disconnect(),
  };
}
module.exports={openDesktopStore};
