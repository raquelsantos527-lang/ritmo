const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('path');

let mainWindow;
let isDevelopment = process.argv.includes('--dev');

// Criar janela principal
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false
    },
    icon: path.join(__dirname, 'ritmo-icon.png')
  });

  // Carregar arquivo ou URL
  const startUrl = isDevelopment
    ? 'http://localhost:5500' // Se estiver desenvolvendo com Live Server
    : `file://${path.join(__dirname, 'index.html')}`; // Se for build

  mainWindow.loadURL(startUrl);

  // Abrir DevTools em desenvolvimento
  if (isDevelopment) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Criar menu da aplicação
  createMenu();
}

// Criar menu
function createMenu() {
  const template = [
    {
      label: 'Arquivo',
      submenu: [
        {
          label: 'Sair',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            app.quit();
          }
        }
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
        { role: 'paste' }
      ]
    },
    {
      label: 'Exibir',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Ajuda',
      submenu: [
        {
          label: 'Sobre Ritmo',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Sobre Ritmo',
              message: 'Ritmo v1.0.0',
              detail: 'Seu espaço pessoal de produtividade e foco.\n\nDesenvolvido com Electron + Firebase + PWA',
              buttons: ['OK']
            });
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// Event listeners do Electron
app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

// IPC para comunicação entre React e Electron
ipcMain.on('app-version', (event) => {
  event.reply('app-version', {
    version: app.getVersion(),
    name: 'Ritmo'
  });
});

// Salvar dados localmente
ipcMain.on('save-data', (event, data) => {
  console.log('Dados salvos:', data);
  event.reply('data-saved', { success: true });
});

console.log('🚀 Electron app iniciado!');
