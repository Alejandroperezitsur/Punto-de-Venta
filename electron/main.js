// Desarrollado por Alejandro Pérez Vázquez.
const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const { existsSync } = require('node:fs');

const { openDesktopStore } = require('./desktop-store');
let mainWindow;
let setupAvailable = false;
let store;
let localServer;
const setupFile = path.join(__dirname, 'setup.html');
const frontend = path.join(__dirname, '../client/dist');
async function openRegister() {
    if (!localServer) localServer = await store.listen(frontend);
    await mainWindow.loadURL(localServer.url);
}

const isDev = !app.isPackaged;

async function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        minWidth: 1024,
        minHeight: 700,
        webPreferences: {
            preload: path.join(__dirname,'setup-preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            enableRemoteModule: false,
            sandbox: true,
        },
        icon: path.join(__dirname, 'assets', 'icon.png'),
        title: 'POS Pro',
        show: false,
        backgroundColor: '#0a0a0a',
    });

    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });

    if (isDev) {
        mainWindow.webContents.openDevTools({ mode: 'detach' });
    }

    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https:\/\//i.test(url)) void shell.openExternal(url);
        return { action: 'deny' };
    });

    const template = [
        {
            label: 'POS Pro',
            submenu: [
                {
                    label: 'Acerca de POS Pro',
                    click: async () => {
                        dialog.showMessageBox(mainWindow, {
                            type: 'info',
                            title: 'Acerca de POS Pro',
                            message: 'POS Pro v' + app.getVersion() + '\n\nSistema Profesional de Punto de Venta\nDesarrollado por Alejandro Pérez Vázquez\nTodos los derechos reservados.',
                            buttons: ['OK']
                        });
                    }
                },
                { type: 'separator' },
                { role: 'about' },
                { type: 'separator' },
                { role: 'quit' }
            ]
        },
        {
            label: 'Editar',
            submenu: [
                { role: 'undo' },
                { role: 'redo' },
                { type: 'separator' },
                { role: 'cut' },
                { role: 'copy' },
                { role: 'paste' },
                { role: 'selectAll' }
            ]
        },
        {
            label: 'Ver',
            submenu: [
                { role: 'reload' },
                { role: 'forceReload' },
                { type: 'separator' },
                { role: 'resetZoom' },
                { role: 'zoomIn' },
                { role: 'zoomOut' },
                { type: 'separator' },
                { role: 'togglefullscreen' }
            ]
        },
        {
            label: 'Ayuda',
            submenu: [
                {
                    label: 'Documentacion',
                    click: async () => {
                        await shell.openExternal('https://github.com/Alejandroperezitsur/Punto-de-Venta');
                    }
                }
            ]
        }
    ];

    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);
    if (isDev) return mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.on('will-navigate', (event,target) => {
        if (!localServer || new URL(target).origin !== localServer.url) event.preventDefault();
    });
    if (await store.hasOwner()) await openRegister();
    else {
        setupAvailable = true;
        await mainWindow.loadFile(setupFile);
    }
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
    if (!isDev) {
        const userData = app.getPath('userData');
        const legacy = path.join(userData, 'IndexedDB', 'file__0.indexeddb.leveldb', 'CURRENT');
        if (existsSync(legacy) && !existsSync(path.join(userData, 'pos.sqlite'))) {
            dialog.showErrorBox('Datos de POS Pro 1.0',
                'Conserva tu instalación anterior. POS Pro 1.1 usa SQLite y requiere una migración de los datos de POS Pro 1.0.');
            app.quit();
            return;
        }
        store = await openDesktopStore(process.resourcesPath, userData);
    }
    ipcMain.handle('pos:initialize-owner', async (event, username, password) => {
        if (!setupAvailable || event.sender !== mainWindow?.webContents ||
            event.senderFrame !== event.sender.mainFrame || !event.senderFrame.url.startsWith('file:')) {
            throw new Error('Solicitud inválida');
        }
        if (typeof username !== 'string' || typeof password !== 'string') return 'Revisa los campos.';
        setupAvailable = false;
        try {
            await store.setup(username, password);
            await openRegister();
        } catch {
            setupAvailable = true;
            return 'Revisa el usuario y la contraseña (10 caracteres como mínimo y 72 bytes como máximo).';
        }
    });
    await createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
}).catch(error => {
    console.error('No se pudo iniciar el punto de venta:', error);
    dialog.showErrorBox('Punto de Venta', error.message);
    app.quit();
});

app.on('before-quit', () => { localServer?.server.close(); });
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
