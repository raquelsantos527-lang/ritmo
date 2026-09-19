const { contextBridge, ipcRenderer } = require('electron');

// Expor apenas funções seguras ao app web
contextBridge.exposeInMainWorld('electron', {
  // Versão do app
  appVersion: () => ipcRenderer.invoke('app-version'),
  
  // Salvar dados
  saveData: (data) => ipcRenderer.send('save-data', data),
  
  // Ouvir respostas
  onDataSaved: (callback) => ipcRenderer.on('data-saved', (event, data) => callback(data)),
  
  // Plataforma
  platform: process.platform,
  
  // Notificações
  showNotification: (title, options) => {
    return new window.Notification(title, options);
  }
});

console.log('✅ Preload script carregado');
