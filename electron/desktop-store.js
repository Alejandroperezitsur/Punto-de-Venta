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
