const {spawnSync}=require('node:child_process');
function run(file,args,options={}) {
  const result=spawnSync(process.execPath,[file,...args],{stdio:'inherit',...options});
  if (result.status!==0) process.exit(result.status || 1);
}
run(process.env.npm_execpath,['ci','--no-audit','--no-fund'],{cwd:'client'});
run(process.env.npm_execpath,['run','build'],{cwd:'client',env:{...process.env,ELECTRON_BUILD:'true',VITE_API_URL:'/api'}});
const builderArgs=process.argv.slice(2);
if(!builderArgs.some(arg=>arg==='--publish'||arg.startsWith('--publish='))){
  for(let i=builderArgs.length-1;i>=0;i--){
    if(builderArgs[i]==='never') builderArgs.splice(i,1);
  }
  builderArgs.push('--publish=never');
}
run(require.resolve('electron-builder/cli'),builderArgs);
