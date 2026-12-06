const path = require('node:path');
const fs = require('node:fs/promises');

module.exports = async function afterPack(context) {
  const root = path.join(context.packager.projectDir, 'build', 'desktop-server');
  const resources = context.electronPlatformName === 'darwin'
    ? path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app', 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources');
  const modules = path.join(root, 'node_modules');
  await fs.access(path.join(modules, '@prisma', 'client', 'package.json'));
  await fs.access(path.join(modules, '.prisma', 'client', 'index.js'));
  await fs.cp(modules, path.join(resources, 'desktop-server', 'node_modules'), {
    recursive: true,
    filter: source => {
      const name = path.basename(source);
      return name !== '.cache' && name !== '.bin' && name !== '.env' &&
        !/\.(?:db|sqlite3?|backup)(?:[.-].*)?$/i.test(name);
    },
  });
};
