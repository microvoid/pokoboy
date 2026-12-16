import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';

const MAX_ROM_BYTES = 64 * 1024 * 1024;
const CONSOLE_EXT_MAP = {
  nes: 'nes', unf: 'nes', unif: 'nes',
  gba: 'gba', gbc: 'gbc', gb: 'gb',
  sfc: 'snes', smc: 'snes', fig: 'snes', swc: 'snes',
  md: 'md', gen: 'md', smd: 'md', sms: 'md', gg: 'md',
};

function getExtLower(name) {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function normalizeScannedPayload(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(pokoboy|bitpocket|nespocket|retropocket):\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const inner = u.searchParams.get('url');
      if (inner && /^https?:\/\//i.test(inner)) return inner;
    } catch {
      return null;
    }
  }
  return null;
}

function extractRomFromBytes(rawBytes, suggestedName) {
  if (rawBytes.byteLength > MAX_ROM_BYTES) throw new Error('OVER_SIZE');
  if (rawBytes.byteLength < 16) throw new Error('TOO_SHORT');
  let romBytes = rawBytes;
  let fileName = suggestedName || 'game.nes';
  if (rawBytes[0] === 0x50 && rawBytes[1] === 0x4b && rawBytes[2] === 0x03 && rawBytes[3] === 0x04) {
    const entries = unzipSync(rawBytes);
    const keys = Object.keys(entries).filter((k) => !k.endsWith('/') && !k.toLowerCase().includes('__macosx'));
    if (keys.length === 0) throw new Error('EMPTY_ZIP');
    const consoleKey = keys.find((k) => getExtLower(k) in CONSOLE_EXT_MAP);
    if (consoleKey) {
      romBytes = entries[consoleKey];
      fileName = consoleKey.split('/').pop() || suggestedName;
    } else {
      return { romBytes: rawBytes, fileName, system: 'arcade', mapper: 0, preserveOriginalFileName: true };
    }
  }
  const ext = getExtLower(fileName);
  const isInes = romBytes[0] === 0x4e && romBytes[1] === 0x45 && romBytes[2] === 0x53 && romBytes[3] === 0x1a;
  if (ext === 'nes' || isInes) {
    if (!isInes) throw new Error('BAD_MAGIC');
    const mapper = ((romBytes[6] >> 4) & 0x0f) | (romBytes[7] & 0xf0);
    return { romBytes, fileName, system: 'nes', mapper, preserveOriginalFileName: false };
  }
  if (ext === 'gba') {
    if (romBytes.byteLength < 0xc0) throw new Error('BAD_GBA');
    return { romBytes, fileName, system: 'gba', mapper: 0, preserveOriginalFileName: false };
  }
  if (ext === 'gbc' || ext === 'gb') {
    return { romBytes, fileName, system: ext, mapper: 0, preserveOriginalFileName: false };
  }
  if (['sfc', 'smc', 'fig', 'swc'].includes(ext)) {
    if (romBytes.byteLength < 0x8000) throw new Error('BAD_SNES');
    return { romBytes, fileName, system: 'snes', mapper: 0, preserveOriginalFileName: false };
  }
  if (['md', 'gen', 'smd', 'sms', 'gg', 'bin'].includes(ext)) {
    return { romBytes, fileName, system: 'md', mapper: 0, preserveOriginalFileName: false };
  }
  throw new Error('UNSUPPORTED_FORMAT');
}

// 1. Real bundled NES ROMs validation (optional local test-roms + always-present starter-roms)
const romDir = path.resolve(import.meta.dirname, '../scripts/test-roms');
const starterDir = path.resolve(import.meta.dirname, '../modules/nes-engine/assets/starter-roms');
const mappersSeen = new Set();
if (fs.existsSync(romDir)) {
  const romFiles = fs.readdirSync(romDir).filter((f) => f.endsWith('.nes')).sort();
  assert.equal(romFiles.length, 10, 'Expected 10 real .nes ROMs');
  for (const f of romFiles) {
    const buf = new Uint8Array(fs.readFileSync(path.join(romDir, f)));
    const parsed = extractRomFromBytes(buf, f);
    assert.equal(parsed.system, 'nes');
    mappersSeen.add(parsed.mapper);
  }
  assert.ok(mappersSeen.has(0) && mappersSeen.has(1) && mappersSeen.has(2) && mappersSeen.has(4));
}

// 2. Multi-system format classification & Arcade ZIP basename preservation
const sampleRom = new Uint8Array(fs.readFileSync(path.join(starterDir, 'twindragons.nes')));
const zippedNes = zipSync({ 'nested/twindragons.nes': sampleRom });
const fromZipNes = extractRomFromBytes(zippedNes, 'bundle.zip');
assert.equal(fromZipNes.system, 'nes');
assert.equal(fromZipNes.fileName, 'twindragons.nes');

const arcadeZip = zipSync({ 'gridlee.u1': new Uint8Array(2048), 'gridlee.u2': new Uint8Array(2048) });
const fromArcade = extractRomFromBytes(arcadeZip, 'gridlee.zip');
assert.equal(fromArcade.system, 'arcade');
assert.equal(fromArcade.preserveOriginalFileName, true);
assert.equal(fromArcade.fileName, 'gridlee.zip');

assert.equal(extractRomFromBytes(new Uint8Array(512), 'demo.gba').system, 'gba');
assert.equal(extractRomFromBytes(new Uint8Array(512), 'demo.gbc').system, 'gbc');
assert.equal(extractRomFromBytes(new Uint8Array(512), 'demo.gb').system, 'gb');
assert.equal(extractRomFromBytes(new Uint8Array(0x8000), 'demo.sfc').system, 'snes');
assert.equal(extractRomFromBytes(new Uint8Array(0x8000), 'demo.md').system, 'md');

// 3. Negative counterexamples
assert.throws(() => extractRomFromBytes(new Uint8Array([1, 2, 3, 4]), 'tiny.nes'), /TOO_SHORT/);
assert.throws(() => extractRomFromBytes(new TextEncoder().encode('<html>404 Not Found</html>'), 'bad.nes'), /BAD_MAGIC/);
assert.throws(() => extractRomFromBytes(new Uint8Array(MAX_ROM_BYTES + 1), 'huge.gba'), /OVER_SIZE/);
assert.throws(() => extractRomFromBytes(new Uint8Array(256), 'tiny.sfc'), /BAD_SNES/);
assert.throws(() => extractRomFromBytes(new Uint8Array(256), 'notes.txt'), /UNSUPPORTED_FORMAT/);
assert.equal(normalizeScannedPayload('not-a-url'), null);
assert.equal(normalizeScannedPayload('javascript:alert(1)'), null);
assert.equal(
  normalizeScannedPayload('pokoboy://play?url=http%3A%2F%2F127.0.0.1%3A8787%2Fapotris.gba'),
  'http://127.0.0.1:8787/apotris.gba'
);
assert.equal(
  normalizeScannedPayload('retropocket://play?url=http%3A%2F%2F127.0.0.1%3A8787%2Fgridlee.zip'),
  'http://127.0.0.1:8787/gridlee.zip'
);

// 4. Verify all 12 bundled Starter Pack ROMs & PNG thumbnails + SHA-256 integrity
import crypto from 'node:crypto';
const starterManifest = JSON.parse(fs.readFileSync(path.join(starterDir, 'manifest.json'), 'utf8'));
assert.equal(starterManifest.length, 12, 'Expected 12 curated starter games');
const starterSystems = new Set();
for (const entry of starterManifest) {
  const romBytes = new Uint8Array(fs.readFileSync(path.join(starterDir, entry.fileName)));
  const sha = crypto.createHash('sha256').update(romBytes).digest('hex');
  assert.equal(sha, entry.sha256, `SHA-256 mismatch for starter ${entry.fileName}`);
  assert.ok(fs.existsSync(path.join(starterDir, entry.thumbFile)), `Missing thumb ${entry.thumbFile}`);
  const parsed = extractRomFromBytes(romBytes, entry.fileName);
  assert.equal(parsed.system, entry.system, `System mismatch for ${entry.fileName}`);
  starterSystems.add(entry.system);
}
assert.equal(starterSystems.size, 7, `Expected all 7 systems in starter pack, got ${[...starterSystems]}`);

console.log(`PASS: Verified all 7 systems, 12 bundled starter games (SHA-256 + thumbnails), Mappers ${[...mappersSeen].sort().join(',')}, and 7 negative counterexamples.`);
