const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
    throw new Error('DATABASE_URL requerida');
}
const prisma = new PrismaClient({
    datasources: {
        db: {
            url: databaseUrl
        }
    }
});

async function initializeStore(ownerName, ownerPassword) {
    const defaultStore = await prisma.$transaction(async tx => {
        const existingStore = await tx.store.findUnique({ where: { id: 1 } });
        if (existingStore && await tx.userStore.count({
            where: { store_id: existingStore.id, role: 'admin', user: { active: 1 } }
        })) return existingStore;

        const username = ownerName?.trim();
        const password = ownerPassword;
        if (!username || !password || password.length < 10 || Buffer.byteLength(password) > 72) {
            throw new Error('Define POS_ADMIN_USERNAME y POS_ADMIN_PASSWORD (10 caracteres como mínimo, 72 bytes como máximo).');
        }

        const reseller = await tx.reseller.upsert({
            where: { id: 1 }, update: {},
            create: { id: 1, name: 'Default Reseller', domain: 'default' }
        });
        const store = existingStore ?? await tx.store.create({
            data: { id: 1, name: 'Mi Tienda Principal', active: 1, reseller_id: reseller.id }
        });
        const admin = await tx.user.create({
            data: { username, password_hash: await bcrypt.hash(password, 12), active: 1 }
        });
        await tx.userStore.create({
            data: { user_id: admin.id, store_id: store.id, role: 'admin' }
        });
        return store;
    });

    // Create default license (TRIAL)
    // machine_id is usually set by client, but we set a default here or leave null
    await prisma.license.upsert({
        where: { license_key: 'TRIAL-DEFAULT' },
        update: {},
        create: {
            store_id: defaultStore.id,
            license_key: 'TRIAL-DEFAULT',
            license_type: 'trial',
            expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
            features: JSON.stringify({ maxProducts: 1000 })
        }
    });

    console.log('Tienda inicializada:', defaultStore.name);
}

module.exports = { initializeStore };

if (require.main === module) initializeStore(process.env.POS_ADMIN_USERNAME, process.env.POS_ADMIN_PASSWORD)
    .then(async () => {
        await prisma.$disconnect();
    })
    .catch(async (e) => {
        console.error(e);
        await prisma.$disconnect();
        process.exit(1);
    });
