const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('firstRun',{create:(username,password)=>ipcRenderer.invoke('pos:initialize-owner',username,password)});
