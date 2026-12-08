const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('electron', Object.freeze({ isElectron: true, platform: process.platform }));
