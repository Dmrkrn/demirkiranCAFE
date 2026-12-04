const sharp = require('sharp');
const pngToIco = require('png-to-ico').default;
const fs = require('fs');
const path = require('path');

async function generateIcons() {
    const svgPath = path.join(__dirname, '../src/assets/logo.svg');
    const svgBuffer = fs.readFileSync(svgPath);

    // 1. 512x512 crisp PNGs for Electron, Web, and React assets
    const png512 = await sharp(svgBuffer, { density: 300 })
        .resize(512, 512)
        .png()
        .toBuffer();

    fs.writeFileSync(path.join(__dirname, '../src/assets/logo.png'), png512);
    fs.writeFileSync(path.join(__dirname, '../public/logo.png'), png512);
    fs.writeFileSync(path.join(__dirname, '../public/icon.png'), png512);
    console.log('✅ 512x512 logo.png ve icon.png oluşturuldu');

    // 2. Multi-size ICO for Windows Taskbar & NSIS Installer
    const sizes = [16, 32, 48, 64, 128, 256];
    const icoBuffers = await Promise.all(
        sizes.map((size) =>
            sharp(svgBuffer, { density: 300 })
                .resize(size, size)
                .png()
                .toBuffer()
        )
    );

    const icoBuffer = await pngToIco(icoBuffers);
    fs.writeFileSync(path.join(__dirname, '../public/icon.ico'), icoBuffer);
    console.log('✅ Multi-size public/icon.ico oluşturuldu');
}

generateIcons().catch((err) => {
    console.error('❌ İkon oluşturma hatası:', err);
    process.exit(1);
});
