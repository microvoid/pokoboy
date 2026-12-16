#!/usr/bin/env node
/**
 * Local LAN HTTP ROM server for scanning your own .nes files with NES Pocket.
 * Usage: node scripts/serve-qr-roms.mjs [dir-with-nes-files] [port]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const romDir = path.resolve(process.argv[2] || path.join(import.meta.dirname, 'test-roms'));
const port = Number(process.argv[3] || 8787);

function getLanIp() {
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return '127.0.0.1';
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/' || urlPath === '/index.html') {
    const files = fs.existsSync(romDir)
      ? fs.readdirSync(romDir).filter((f) => /\.(nes|zip)$/i.test(f)).sort()
      : [];
    const base = `http://${req.headers.host || `${getLanIp()}:${port}`}`;
    const rows = files
      .map((f) => {
        const fileUrl = `${base}/${encodeURIComponent(f)}`;
        return `<li><a href="${fileUrl}">${f}</a> — <code>${fileUrl}</code></li>`;
      })
      .join('\n');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>NES Pocket Local ROM Server</title>
      <body style="font-family:-apple-system,sans-serif;max-width:720px;margin:40px auto;padding:0 20px">
      <h1>NES Pocket 本地 ROM 目录</h1>
      <p>将任意 .nes 链接生成二维码并用 NES Pocket 扫码即可即下即玩。</p>
      <ul>${rows || '<li>目录中暂无 .nes 文件</li>'}</ul></body>`);
    return;
  }

  const safeName = path.basename(urlPath);
  const fullPath = path.join(romDir, safeName);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const stat = fs.statSync(fullPath);
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': stat.size,
    'Content-Disposition': `attachment; filename="${safeName}"`,
  });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(port, '0.0.0.0', () => {
  console.log(`NES Pocket ROM server listening on http://${getLanIp()}:${port}/ (dir: ${romDir})`);
});
