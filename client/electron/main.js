const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const { autoUpdater } = require('electron-updater');
const log = require('electron-log');

// Loglama ayarları
log.transports.file.level = 'info';
autoUpdater.logger = log;
log.info('App starting...');

// Development modunda mı?
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

// Throttling'i devre dışı bırak (Arka planda çalışması için - AGRESİF)
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// YouTube iframe autoplay için kritik: Kullanıcı etkileşimi olmadan ses çalmaya izin ver
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// WGC (Windows Graphics Capture) yerine eski DXGI/GDI capture zorla (Donma sorununu çözmek için)
app.commandLine.appendSwitch('disable-features', 'WebRtcAllowWgcWindowCapturer');

// Auto-updater ayarları
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

/**
 * Ana pencereyi oluştur
 */
function createWindow() {
    const mainWindow = new BrowserWindow({
        width: 1280,
        height: 720,
        minWidth: 800,
        minHeight: 600,
        show: false, // Explicitly show window

        // İkon (Görev çubuğu için)
        icon: path.join(__dirname, isDev ? '../public/icon.png' : '../dist/icon.png'),

        // Pencere stilleri (Discord benzeri görünüm)
        backgroundColor: '#1a1a2e', // Koyu arka plan
        frame: false, // Çerçevesiz pencere (Modern görünüm için)
        titleBarStyle: 'hidden', // macOS için
        autoHideMenuBar: true, // Menu bar'ı gizle

        // Web ayarları
        webPreferences: {
            nodeIntegration: false,           // Güvenlik: Node.js API'lerini kapatıyoruz
            contextIsolation: true,           // Güvenlik: Renderer'ı izole ediyoruz
            preload: path.join(__dirname, 'preload.js'), // Köprü script
            backgroundThrottling: false,      // Ses işleme için throttling'i kapat
            autoplayPolicy: 'no-user-gesture-required', // YouTube iframe ses otomatik oynatma
            webSecurity: false,               // YouTube iframe audio: file:// -> https:// arası izin ver
        },
    });

    // Menü çubuğunu tamamen kaldır (Windows/Linux için)
    mainWindow.setMenuBarVisibility(false);


    // Development'ta Vite dev server'dan yükle
    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
    } else {
        // Production'da file:// yerine local HTTP server üzerinden servis et
        // Neden: YouTube iframe, file:// origin'den yüklenince ses çalmayı reddediyor.
        // HTTP üzerinden servis edince origin http://127.0.0.1:PORT olur ve YouTube normal çalışır.
        const distPath = path.join(__dirname, '../dist');

        const mimeTypes = {
            '.html': 'text/html',
            '.js': 'application/javascript',
            '.css': 'text/css',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.svg': 'image/svg+xml',
            '.ico': 'image/x-icon',
            '.json': 'application/json',
            '.woff': 'font/woff',
            '.woff2': 'font/woff2',
            '.ttf': 'font/ttf',
            '.map': 'application/json',
        };

        const server = http.createServer((req, res) => {
            let urlPath = req.url.split('?')[0]; // Query string'i temizle
            if (urlPath === '/') urlPath = '/index.html';

            const filePath = path.join(distPath, urlPath);
            const ext = path.extname(filePath).toLowerCase();
            const contentType = mimeTypes[ext] || 'application/octet-stream';

            fs.readFile(filePath, (err, data) => {
                if (err) {
                    // SPA fallback: Dosya bulunamazsa index.html dön
                    fs.readFile(path.join(distPath, 'index.html'), (err2, data2) => {
                        if (err2) {
                            res.writeHead(404);
                            res.end('Not Found');
                        } else {
                            res.writeHead(200, { 'Content-Type': 'text/html' });
                            res.end(data2);
                        }
                    });
                } else {
                    res.writeHead(200, { 'Content-Type': contentType });
                    res.end(data);
                }
            });
        });

        const TARGET_PORT = 32800;

        server.listen(TARGET_PORT, '127.0.0.1');

        server.on('listening', () => {
            const port = server.address().port;
            log.info(`🌐 Production HTTP server başlatıldı: http://127.0.0.1:${port}`);
            mainWindow.loadURL(`http://127.0.0.1:${port}`);
        });

        server.on('error', (e) => {
            if (e.code === 'EADDRINUSE') {
                log.warn(`Port ${TARGET_PORT} kullanımda, rastgele porta geçiliyor. (Dikkat: LocalStorage sıfırlanabilir)`);
                server.listen(0, '127.0.0.1'); // Fallback to random if exact port is blocked
            } else {
                log.error('HTTP Server Error:', e);
            }
        });
    }

    // Pencere kapandığında
    mainWindow.on('closed', () => {
    });

    /**
     * Pencere Kontrol IPC Handler'ları
     */
    ipcMain.on('window-minimize', () => {
        mainWindow.minimize();
    });

    ipcMain.on('window-maximize', () => {
        if (mainWindow.isMaximized()) {
            mainWindow.unmaximize();
        } else {
            mainWindow.maximize();
        }
    });

    // ready-to-show: İçerik yüklendiğinde pencereyi göster
    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
        mainWindow.focus();
    });

    ipcMain.on('window-close', () => {
        mainWindow.close();
    });

    /**
     * Auto-Updater Event'leri
     */
    autoUpdater.on('checking-for-update', () => {
        log.info('🔍 Güncelleme kontrol ediliyor...');
    });

    autoUpdater.on('update-available', (info) => {
        log.info('✅ Güncelleme mevcut:', info.version);
        mainWindow.webContents.send('update-available', info);
    });

    autoUpdater.on('update-not-available', () => {
        log.info('ℹ️ Uygulama güncel');
    });

    autoUpdater.on('download-progress', (progress) => {
        log.info(`📥 İndiriliyor: ${Math.round(progress.percent)}%`);
        mainWindow.webContents.send('update-progress', progress);
    });

    autoUpdater.on('update-downloaded', (info) => {
        log.info('📦 Güncelleme indirildi, yeniden başlatılacak');
        mainWindow.webContents.send('update-downloaded', info);
    });

    autoUpdater.on('error', (err) => {
        log.error('❌ Güncelleme hatası:', err);
    });

    return mainWindow;
}

/**
 * Uygulama hazır olduğunda
 */
app.whenReady().then(() => {
    createWindow();

    // Production'da güncelleme kontrolü yap
    if (!isDev) {
        autoUpdater.checkForUpdatesAndNotify();
    }

    // macOS: Dock'a tıklandığında pencere yoksa yenisini aç
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

// IPC: Güncellemeyi yükle ve uygulamayı yeniden başlat
ipcMain.on('install-update', () => {
    // isSilent: true, isForceRunAfter: true -> Sesizce (kullanıcı onayı beklemeden) arka planda kur ve hemen başla
    autoUpdater.quitAndInstall(true, true);
});

/**
 * Tüm pencereler kapandığında
 */
app.on('window-all-closed', () => {
    stopLoopbackProcess();
    stopDjLoopbackProcess();
    // macOS'ta Command+Q yapılana kadar uygulamayı açık tut
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

/**
 * IPC (Inter-Process Communication) Event'leri
 */
// IPC: Desktop Sources
ipcMain.handle('get-desktop-sources', async () => {
    const { desktopCapturer } = require('electron');
    const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'],
        thumbnailSize: { width: 320, height: 180 },
    });

    return sources.map(source => ({
        id: source.id,
        name: source.name,
        thumbnail: source.thumbnail.toDataURL(),
    }));
});

// ==========================================
// Global Keybinds (Passive / uIOhook)
// ==========================================
const { uIOhook } = require('uiohook-napi');

let globalKeybinds = {
    toggleMic: null,
    toggleSpeaker: null
};

// Frontend'den keybind map'ini al (uIOhook kodlarıyla)
ipcMain.on('update-global-keybinds', (event, keybinds) => {
    globalKeybinds = keybinds;
});

// Hook event listener
uIOhook.on('input', (e) => {
    if (e.type === 4) {
        if (globalKeybinds.toggleMic && e.keycode === globalKeybinds.toggleMic) {
            const wins = BrowserWindow.getAllWindows();
            wins.forEach(win => win.webContents.send('global-shortcut-triggered', 'toggleMic'));
        }
        if (globalKeybinds.toggleSpeaker && e.keycode === globalKeybinds.toggleSpeaker) {
            const wins = BrowserWindow.getAllWindows();
            wins.forEach(win => win.webContents.send('global-shortcut-triggered', 'toggleSpeaker'));
        }
    }
});

// Hook'u başlat (Biraz gecikmeli başlat ki UI çizilsin)
setTimeout(() => {
    log.info('Starting uIOhook...');
    uIOhook.start();
}, 2000);

// Uygulama kapanırken hook'u durdur
app.on('will-quit', () => {
    uIOhook.stop();
    stopLoopbackProcess();
    stopDjLoopbackProcess();
});

// ==========================================
// Windows WASAPI Process Loopback (Self-Excluded System Audio)
// ==========================================
let loopbackProcess = null;

function getAudioLoopbackPath() {
    return app.isPackaged
        ? path.join(process.resourcesPath, 'bin', 'AudioLoopback.exe')
        : path.join(__dirname, 'bin', 'AudioLoopback.exe');
}

function stopLoopbackProcess() {
    const proc = loopbackProcess;
    loopbackProcess = null;
    if (proc && !proc.killed) {
        try {
            proc.kill();
        } catch (err) {
            log.warn('⚠️ AudioLoopback durdurulamadı:', err);
        }
    }
}

ipcMain.handle('start-process-loopback', async (event) => {
    if (process.platform !== 'win32') {
        return { success: false, error: 'Unsupported platform' };
    }

    stopLoopbackProcess();

    const exePath = getAudioLoopbackPath();
    if (!fs.existsSync(exePath)) {
        log.error('❌ AudioLoopback.exe bulunamadı:', exePath);
        return { success: false, error: 'AudioLoopback.exe bulunamadı' };
    }

    return new Promise((resolve) => {
        let settled = false;
        let stderrText = '';
        let remainder = Buffer.alloc(0);

        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            resolve(result);
        };

        const proc = spawn(exePath, [String(process.pid)], {
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        loopbackProcess = proc;

        const timeoutId = setTimeout(() => {
            if (!settled) {
                log.error('❌ AudioLoopback başlatma zaman aşımı');
                if (loopbackProcess === proc) stopLoopbackProcess();
                finish({ success: false, error: 'Loopback start timeout' });
            }
        }, 2500);

        proc.stderr.on('data', (chunk) => {
            stderrText += chunk.toString('utf8');
            if (stderrText.includes('READY')) {
                log.info('🔊 Process-excluded WASAPI loopback aktif (exclude PID tree:', process.pid, ')');
                finish({ success: true });
            }
        });

        proc.stdout.on('data', (chunk) => {
            if (loopbackProcess !== proc) return;
            const buf = remainder.length > 0 ? Buffer.concat([remainder, chunk]) : chunk;
            const alignedLen = buf.length - (buf.length % 8);
            remainder = alignedLen < buf.length ? Buffer.from(buf.subarray(alignedLen)) : Buffer.alloc(0);

            if (alignedLen > 0 && !event.sender.isDestroyed()) {
                event.sender.send('process-loopback-audio', buf.subarray(0, alignedLen));
            }
        });

        proc.on('error', (err) => {
            log.error('❌ AudioLoopback process hatası:', err);
            if (loopbackProcess === proc) loopbackProcess = null;
            finish({ success: false, error: err.message });
        });

        proc.on('exit', (code) => {
            if (loopbackProcess === proc) loopbackProcess = null;
            if (!settled) {
                const errMsg = stderrText.trim() || `Exited with code ${code}`;
                log.error('❌ AudioLoopback erken kapandı:', errMsg);
                finish({ success: false, error: errMsg });
            }
        });
    });
});

ipcMain.handle('stop-process-loopback', async () => {
    stopLoopbackProcess();
    return { success: true };
});

// ==========================================
// Windows WASAPI Process Loopback (DJ Modu - Uygulama Sesi Paylaşımı)
// ==========================================
let djLoopbackProcess = null;

function stopDjLoopbackProcess() {
    const proc = djLoopbackProcess;
    djLoopbackProcess = null;
    if (proc && !proc.killed) {
        try {
            proc.kill();
        } catch (err) {
            log.warn('⚠️ DJ AudioLoopback durdurulamadı:', err);
        }
    }
}

ipcMain.handle('list-audio-apps', async () => {
    if (process.platform !== 'win32') {
        return [];
    }

    const exePath = getAudioLoopbackPath();
    if (!fs.existsSync(exePath)) {
        log.warn('⚠️ AudioLoopback.exe bulunamadı (list-audio-apps):', exePath);
        return [];
    }

    return new Promise((resolve) => {
        execFile(
            exePath,
            ['list', String(process.pid)],
            { windowsHide: true, encoding: 'utf8', timeout: 4000, maxBuffer: 1024 * 1024 },
            (err, stdout) => {
                if (err) {
                    log.warn('⚠️ list-audio-apps hatası:', err.message);
                    resolve([]);
                    return;
                }
                try {
                    const parsed = JSON.parse((stdout || '[]').trim() || '[]');
                    resolve(Array.isArray(parsed) ? parsed : []);
                } catch (parseErr) {
                    log.warn('⚠️ list-audio-apps JSON parse hatası:', parseErr.message);
                    resolve([]);
                }
            }
        );
    });
});

ipcMain.handle('start-dj-loopback', async (event, targetPid) => {
    if (process.platform !== 'win32') {
        return { success: false, error: 'Unsupported platform' };
    }

    const pidNum = Number(targetPid);
    if (!Number.isInteger(pidNum) || pidNum <= 0) {
        return { success: false, error: 'Geçersiz uygulama PID' };
    }

    stopDjLoopbackProcess();

    const exePath = getAudioLoopbackPath();
    if (!fs.existsSync(exePath)) {
        log.error('❌ AudioLoopback.exe bulunamadı:', exePath);
        return { success: false, error: 'AudioLoopback.exe bulunamadı' };
    }

    return new Promise((resolve) => {
        let settled = false;
        let stderrText = '';
        let remainder = Buffer.alloc(0);

        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            resolve(result);
        };

        const proc = spawn(exePath, ['include', String(pidNum), String(process.pid)], {
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        djLoopbackProcess = proc;

        const timeoutId = setTimeout(() => {
            if (!settled) {
                log.error('❌ DJ AudioLoopback başlatma zaman aşımı');
                if (djLoopbackProcess === proc) stopDjLoopbackProcess();
                finish({ success: false, error: 'DJ loopback start timeout' });
            }
        }, 3000);

        proc.stderr.on('data', (chunk) => {
            stderrText += chunk.toString('utf8');
            if (stderrText.includes('READY')) {
                log.info('🎧 DJ WASAPI process loopback aktif (target PID:', pidNum, ')');
                finish({ success: true });
            }
        });

        proc.stdout.on('data', (chunk) => {
            if (djLoopbackProcess !== proc) return;
            const buf = remainder.length > 0 ? Buffer.concat([remainder, chunk]) : chunk;
            const alignedLen = buf.length - (buf.length % 8);
            remainder = alignedLen < buf.length ? Buffer.from(buf.subarray(alignedLen)) : Buffer.alloc(0);

            if (alignedLen > 0 && !event.sender.isDestroyed()) {
                event.sender.send('dj-loopback-audio', buf.subarray(0, alignedLen));
            }
        });

        proc.on('error', (err) => {
            log.error('❌ DJ AudioLoopback process hatası:', err);
            if (djLoopbackProcess === proc) djLoopbackProcess = null;
            finish({ success: false, error: err.message });
        });

        proc.on('exit', (code) => {
            const wasActive = djLoopbackProcess === proc;
            if (wasActive) djLoopbackProcess = null;
            if (!settled) {
                const errMsg = stderrText.trim() || `Exited with code ${code}`;
                log.error('❌ DJ AudioLoopback erken kapandı:', errMsg);
                finish({ success: false, error: errMsg });
            } else if (wasActive && !event.sender.isDestroyed()) {
                event.sender.send('dj-loopback-ended', { code });
            }
        });
    });
});

ipcMain.handle('stop-dj-loopback', async () => {
    stopDjLoopbackProcess();
    return { success: true };
});

// IPC: Open External Link
ipcMain.handle('open-external', async (event, url) => {
    const { shell } = require('electron');
    await shell.openExternal(url);
});

// IPC: App Version
ipcMain.handle('get-app-version', () => {
    return app.getVersion();
});
