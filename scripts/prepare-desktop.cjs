const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'server');
const stage = path.join(root, 'build', 'desktop-server');
fs.mkdirSync(stage, { recursive: true });
for (const file of ['package.json','package-lock.json','tsconfig.json','index.ts','config.js','cron.js','db.js','logger.js','seed.js']) {
  fs.copyFileSync(path.join(source,file), path.join(stage,file));
}
for (const dir of ['routes','middleware','services','validators']) {
  fs.cpSync(path.join(source,dir),path.join(stage,dir), { recursive: true });
}
fs.mkdirSync(path.join(stage,'prisma'), { recursive: true });
fs.copyFileSync(path.join(source,'prisma','schema.prisma'),path.join(stage,'prisma','schema.prisma'));
function npm(args) {
  execFileSync(process.execPath,[process.env.npm_execpath,...args],{cwd:stage,stdio:'inherit'});
}
function node(args, capture=false) {
  return execFileSync(process.execPath,args,{cwd:stage,stdio:capture?['ignore','pipe','inherit']:'inherit'});
}
npm(['ci','--ignore-scripts','--no-audit','--no-fund']);
node(['node_modules/prisma/build/index.js','generate']);
const sql = node(['node_modules/prisma/build/index.js','migrate','diff','--from-empty','--to-schema-datamodel','prisma/schema.prisma','--script'],true);
fs.writeFileSync(path.join(stage,'schema.sql'),sql);
node(['node_modules/typescript/bin/tsc']);
npm(['prune','--omit=dev','--ignore-scripts','--no-audit','--no-fund']);
