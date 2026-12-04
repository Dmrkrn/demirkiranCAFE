// Electron'u ELECTRON_RUN_AS_NODE olmadan başlatır (VS Code/Antigravity terminalleri bu değişkeni miras bırakır)
const { spawn } = require('child_process');
const path = require('path');
const electronPath = require('electron'); // Node'dan require edilince binary yolunu döner

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, ['.'], {
    stdio: 'inherit',
    env,
    cwd: path.join(__dirname, '..'),
});

child.on('close', (code) => process.exit(code ?? 0));
