/**
 * Preload Script
 * ==============
 * 
 * Bu script, Main Process ile Renderer Process arasında
 * güvenli bir köprü görevi görür.
 * 
 * contextBridge ile belirli fonksiyonları Renderer'a
 * "expose" ediyoruz. Böylece React tarafından güvenli
 * bir şekilde Electron API'lerine erişebiliriz.
 */

const { contextBridge, ipcRenderer } = require('electron');

// React tarafından erişilebilir API'ler
contextBridge.exposeInMainWorld('electronAPI', {
    /**
     * Mevcut ekran/pencere kaynaklarını al
     * Ekran paylaşımı için kullanılacak
     */
    getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources'),

    /**
     * Windows WASAPI Process-Excluded System Audio Loopback
     */
    startProcessLoopback: () => ipcRenderer.invoke('start-process-loopback'),
    stopProcessLoopback: () => ipcRenderer.invoke('stop-process-loopback'),
    onProcessLoopbackAudio: (callback) => {
        const listener = (_event, chunk) => callback(chunk);
        ipcRenderer.on('process-loopback-audio', listener);
        return () => ipcRenderer.removeListener('process-loopback-audio', listener);
    },

    /**
     * Windows WASAPI Process-Included Audio Loopback (DJ Modu)
     */
    listAudioApps: () => ipcRenderer.invoke('list-audio-apps'),
    startDjLoopback: (targetPid) => ipcRenderer.invoke('start-dj-loopback', targetPid),
    stopDjLoopback: () => ipcRenderer.invoke('stop-dj-loopback'),
    onDjLoopbackAudio: (callback) => {
        const listener = (_event, chunk) => callback(chunk);
        ipcRenderer.on('dj-loopback-audio', listener);
        return () => ipcRenderer.removeListener('dj-loopback-audio', listener);
    },
    onDjLoopbackEnded: (callback) => {
        const listener = (_event, info) => callback(info);
        ipcRenderer.on('dj-loopback-ended', listener);
        return () => ipcRenderer.removeListener('dj-loopback-ended', listener);
    },

    /**
     * Uygulama platform bilgisi
     */
    platform: process.platform,

    /**
     * Electron versiyonu
     */
    /**
     * Electron versiyonu
     */
    electronVersion: process.versions.electron,

    /**
     * Pencere Kontrolleri
     */
    minimizeWindow: () => ipcRenderer.send('window-minimize'),
    maximizeWindow: () => ipcRenderer.send('window-maximize'),
    closeWindow: () => ipcRenderer.send('window-close'),

    /**
     * Güncelleme Kontrolleri
     */
    onUpdateAvailable: (callback) => ipcRenderer.on('update-available', (_event, info) => callback(info)),
    onUpdateProgress: (callback) => ipcRenderer.on('update-progress', (_event, progress) => callback(progress)),
    onUpdateDownloaded: (callback) => ipcRenderer.on('update-downloaded', (_event, info) => callback(info)),
    installUpdate: () => ipcRenderer.send('install-update'),

    /**
     * Global Keybinds
     */
    updateGlobalKeybinds: (keybinds) => ipcRenderer.send('update-global-keybinds', keybinds),
    onGlobalShortcutTriggered: (callback) => {
        const listener = (_event, action) => callback(action);
        ipcRenderer.on('global-shortcut-triggered', listener);
        // Return cleanup function
        return () => ipcRenderer.removeListener('global-shortcut-triggered', listener);
    },
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),

    /**
     * Linkleri harici tarayıcıda aç
     */
    openExternal: (url) => ipcRenderer.invoke('open-external', url),
});

// Window nesnesine eklediğimizi TypeScript'e bildirmek için
// src/types/electron.d.ts dosyasında tanım yapılacak
