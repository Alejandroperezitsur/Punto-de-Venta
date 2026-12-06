const {spawnSync}=require('node:child_process');
function run(file,args,options={}) {
  const result=spawnSync(process.execPath,[file,...args],{stdio:'inherit',...options});
  if (result.status!==0) process.exit(result.status || 1);
}
run(process.env.npm_execpath,['ci','--no-audit','--no-fund'],{cwd:'client'});
run(process.env.npm_execpath,['run','build'],{cwd:'client',env:{...process.env,ELECTRON_BUILD:'true',VITE_API_URL:'/api'}});
run(require.resolve('electron-builder/cli'),process.argv.slice(2));
