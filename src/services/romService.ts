import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { unzipSync } from 'fflate';
import { NesEngine } from '../../modules/nes-engine';
import { tGlobal } from '../i18n';
import {
  deleteHistoryItem,
  findHistoryBySha256,
  findHistoryBySourceUrl,
  getMetaFlag,
  setMetaFlag,
  upsertHistoryItem,
} from '../storage/historyDb';
import type { DownloadProgressState, RetroSystem, RomHistoryItem } from '../types';

const MAX_ROM_BYTES = 64 * 1024 * 1024; // 64 MB safety ceiling (covers 32MB GBA & Arcade zip ROMsets)

const CONSOLE_EXT_MAP: Record<string, RetroSystem> = {
  nes: 'nes',
  unf: 'nes',
  unif: 'nes',
  gba: 'gba',
  gbc: 'gbc',
  gb: 'gb',
  sfc: 'snes',
  smc: 'snes',
  fig: 'snes',
  swc: 'snes',
  md: 'md',
  gen: 'md',
  smd: 'md',
  sms: 'md',
  gg: 'md',
};

function stripFileScheme(uri: string): string {
  return uri.startsWith('file://') ? decodeURIComponent(uri.slice(7)) : uri;
}

function ensureStorageDirs(): { romsDir: Directory; statesDir: Directory; thumbsDir: Directory } {
  const romsDir = new Directory(Paths.document, 'roms');
  const statesDir = new Directory(Paths.document, 'states');
  const thumbsDir = new Directory(Paths.document, 'thumbs');
  romsDir.create({ intermediates: true, idempotent: true });
  statesDir.create({ intermediates: true, idempotent: true });
  thumbsDir.create({ intermediates: true, idempotent: true });
  return { romsDir, statesDir, thumbsDir };
}

function getExtLower(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function isZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function isInesMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 16 &&
    bytes[0] === 0x4e &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x53 &&
    bytes[3] === 0x1a
  );
}

function isGbaHeader(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 0xc0 && bytes[0xb2] === 0x96;
}

function isGbHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 0x150 &&
    bytes[0x104] === 0xce &&
    bytes[0x105] === 0xed &&
    bytes[0x106] === 0x66 &&
    bytes[0x107] === 0x66
  );
}

function isSegaMdHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 0x110) return false;
  return (
    bytes[0x100] === 0x53 && // S
    bytes[0x101] === 0x45 && // E
    bytes[0x102] === 0x47 && // G
    bytes[0x103] === 0x41    // A
  );
}

export interface ExtractedRomPayload {
  romBytes: Uint8Array;
  fileName: string;
  ext: string;
  system: RetroSystem;
  mapper: number;
  preserveOriginalFileName: boolean;
}

/**
 * Validates and classifies a downloaded or imported ROM across all supported systems:
 * NES, GBA, GBC, GB, SNES/SFC, Sega MD/SMS/GG, and FBNeo Arcade (.zip).
 */
export function extractRomFromBytes(
  rawBytes: Uint8Array,
  suggestedName: string
): ExtractedRomPayload {
  if (rawBytes.byteLength > MAX_ROM_BYTES) {
    throw new Error(tGlobal('rom.errOverLimit'));
  }
  if (rawBytes.byteLength < 16) {
    throw new Error(tGlobal('rom.errTooShort'));
  }

  let romBytes = rawBytes;
  let fileName = suggestedName || 'game.nes';

  if (isZipMagic(rawBytes)) {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(rawBytes);
    } catch {
      throw new Error(tGlobal('rom.errBadZip'));
    }
    const keys = Object.keys(entries).filter(
      (k) => !k.endsWith('/') && !k.toLowerCase().includes('__macosx')
    );
    if (keys.length === 0) {
      throw new Error(tGlobal('rom.errEmptyZip'));
    }

    // Check if zip wraps a single console ROM (.nes/.gba/.gbc/.gb/.sfc/.smc/.md/.gen/.sms/.gg)
    const consoleKey = keys.find((k) => {
      const ext = getExtLower(k);
      return ext in CONSOLE_EXT_MAP;
    });

    if (consoleKey) {
      romBytes = entries[consoleKey];
      fileName = consoleKey.split('/').pop() || suggestedName;
    } else {
      // Otherwise treat as FBNeo Arcade ROMset .zip (preserve original archive intact & filename!)
      const zipBase = fileName.toLowerCase().endsWith('.zip') ? fileName : `${fileName}.zip`;
      return {
        romBytes: rawBytes,
        fileName: zipBase,
        ext: 'zip',
        system: 'arcade',
        mapper: 0,
        preserveOriginalFileName: true,
      };
    }
  }

  const ext = getExtLower(fileName);

  // 1. NES validation (strict iNES magic check)
  if (ext === 'nes' || isInesMagic(romBytes)) {
    if (!isInesMagic(romBytes)) {
      throw new Error(tGlobal('rom.errBadInes'));
    }
    const mapper = ((romBytes[6] >> 4) & 0x0f) | (romBytes[7] & 0xf0);
    return {
      romBytes,
      fileName,
      ext: 'nes',
      system: 'nes',
      mapper,
      preserveOriginalFileName: false,
    };
  }

  // 2. GBA
  if (ext === 'gba' || (ext === '' && isGbaHeader(romBytes))) {
    if (romBytes.byteLength < 0xc0) {
      throw new Error(tGlobal('rom.errBadGba'));
    }
    return { romBytes, fileName, ext: 'gba', system: 'gba', mapper: 0, preserveOriginalFileName: false };
  }

  // 3. GB / GBC
  if (ext === 'gbc' || ext === 'gb' || isGbHeader(romBytes)) {
    const isColor =
      ext === 'gbc' || (romBytes.byteLength > 0x143 && (romBytes[0x143] & 0x80) !== 0);
    const sys: RetroSystem = isColor ? 'gbc' : 'gb';
    return { romBytes, fileName, ext: sys, system: sys, mapper: 0, preserveOriginalFileName: false };
  }

  // 4. SNES / SFC
  if (ext === 'sfc' || ext === 'smc' || ext === 'fig' || ext === 'swc') {
    if (romBytes.byteLength < 0x8000) {
      throw new Error(tGlobal('rom.errBadSnes'));
    }
    return { romBytes, fileName, ext, system: 'snes', mapper: 0, preserveOriginalFileName: false };
  }

  // 5. Sega Mega Drive / Genesis / Master System / Game Gear
  if (
    ext === 'md' ||
    ext === 'gen' ||
    ext === 'smd' ||
    ext === 'sms' ||
    ext === 'gg' ||
    (ext === 'bin' && (isSegaMdHeader(romBytes) || romBytes.byteLength >= 0x4000))
  ) {
    return {
      romBytes,
      fileName,
      ext: ext || 'md',
      system: 'md',
      mapper: 0,
      preserveOriginalFileName: false,
    };
  }

  throw new Error(tGlobal('rom.errUnsupported'));
}

// Backward-compatible export for unit tests
export function extractNesFromBytes(
  rawBytes: Uint8Array,
  suggestedName: string
): { nesBytes: Uint8Array; fileName: string; mapper: number } {
  const res = extractRomFromBytes(rawBytes, suggestedName);
  if (res.system !== 'nes') {
    throw new Error(tGlobal('rom.errBadInes'));
  }
  return { nesBytes: res.romBytes, fileName: res.fileName, mapper: res.mapper };
}

const KNOWN_TITLES: Record<string, string> = {
  twindragons: 'Twin Dragons',
  novathesquirrel: 'Nova the Squirrel',
  indivisibleonnes: 'Indivisible NES',
  superuwol: 'Super UWOL',
  owlia: 'The Legends of Owlia',
  nomolos: 'Nomolos: Storming the Catsle',
  driar: 'Driar',
  'sir-ababol-remastered': 'Sir Ababol Remastered',
  'super-tilt-bro': 'Super Tilt Bro.',
  'cheril-the-goddess': 'Cheril the Goddess',
  gridlee: 'Gridlee (Arcade)',
  robby: 'Robby Roto (Arcade)',
  circus: 'Circus (Arcade)',
  crash: 'Crash (Arcade)',
  spectar: 'Spectar (Arcade)',
  targ: 'Targ (Arcade)',
  apotris: 'Apotris (GBA)',
};

function prettifyRomTitle(fileName: string): string {
  const base = fileName.replace(/\.(nes|gba|gbc|gb|sfc|smc|fig|swc|md|gen|bin|smd|sms|gg|zip)$/i, '');
  const known = KNOWN_TITLES[base.toLowerCase()];
  if (known) return known;
  const spaced = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!spaced) return 'Untitled ROM';
  return spaced
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function guessFileNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.split('/').filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg);
  } catch {
    // fallback
  }
  return 'game.nes';
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function commitRomBytes(
  rawBytes: Uint8Array,
  suggestedName: string,
  sourceUrl: string | null
): Promise<RomHistoryItem> {
  const extracted = extractRomFromBytes(rawBytes, suggestedName);
  const sha = await sha256Hex(extracted.romBytes);

  const existing = await findHistoryBySha256(sha);
  if (existing) {
    const f = new File('file://' + existing.romPath);
    if (f.exists) {
      const updated: RomHistoryItem = {
        ...existing,
        system: extracted.system,
        sourceUrl: sourceUrl ?? existing.sourceUrl,
        lastPlayedAt: Date.now(),
      };
      await upsertHistoryItem(updated);
      return updated;
    }
  }

  const { romsDir, statesDir, thumbsDir } = ensureStorageDirs();
  let targetFile: File;
  if (extracted.preserveOriginalFileName) {
    // Arcade zips (FBNeo) match drivers by exact zip basename (e.g. gridlee.zip)
    const arcadeBucket = new Directory(romsDir, `arc_${sha.slice(0, 8)}`);
    arcadeBucket.create({ intermediates: true, idempotent: true });
    const safeName = extracted.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    targetFile = new File(arcadeBucket, safeName);
  } else {
    targetFile = new File(romsDir, `${sha}.${extracted.ext}`);
  }
  targetFile.write(extracted.romBytes);

  const autoStateFile = new File(statesDir, `${sha}.auto.state`);
  const quickStateFile = new File(statesDir, `${sha}.quick.state`);
  const thumbFile = new File(thumbsDir, `${sha}.png`);

  const now = Date.now();
  const item: RomHistoryItem = {
    id: sha.slice(0, 16),
    sha256: sha,
    system: extracted.system,
    title: prettifyRomTitle(extracted.fileName),
    fileName: extracted.fileName,
    romPath: stripFileScheme(targetFile.uri),
    sourceUrl,
    mapper: extracted.mapper,
    romBytes: extracted.romBytes.byteLength,
    thumbnailPath: thumbFile.exists ? stripFileScheme(thumbFile.uri) : null,
    autoStatePath: stripFileScheme(autoStateFile.uri),
    quickStatePath: stripFileScheme(quickStateFile.uri),
    lastPlayedAt: now,
    totalPlaySec: 0,
    createdAt: now,
  };
  await upsertHistoryItem(item);
  return item;
}

export function getExpectedThumbPath(item: RomHistoryItem): string {
  const { thumbsDir } = ensureStorageDirs();
  return stripFileScheme(new File(thumbsDir, `${item.sha256}.png`).uri);
}

export function fileExistsNativePath(nativePath: string | null): boolean {
  if (!nativePath) return false;
  try {
    return new File('file://' + nativePath).exists;
  } catch {
    return false;
  }
}

export function normalizeScannedPayload(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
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

export async function downloadAndInstallRom(
  rawUrl: string,
  onProgress?: (state: DownloadProgressState) => void,
  abortSignal?: AbortSignal
): Promise<RomHistoryItem> {
  const url = normalizeScannedPayload(rawUrl);
  if (!url) {
    throw new Error(tGlobal('rom.errInvalidUrl'));
  }

  const suggestedName = guessFileNameFromUrl(url);
  onProgress?.({
    stage: 'checking',
    fileName: suggestedName,
    progress: 0.08,
    loadedBytes: 0,
    totalBytes: 0,
  });

  const cachedByUrl = await findHistoryBySourceUrl(url);
  if (cachedByUrl && fileExistsNativePath(cachedByUrl.romPath)) {
    const refreshed: RomHistoryItem = { ...cachedByUrl, lastPlayedAt: Date.now() };
    await upsertHistoryItem(refreshed);
    onProgress?.({
      stage: 'launching',
      fileName: cachedByUrl.fileName,
      progress: 1,
      loadedBytes: cachedByUrl.romBytes,
      totalBytes: cachedByUrl.romBytes,
    });
    return refreshed;
  }

  onProgress?.({
    stage: 'downloading',
    fileName: suggestedName,
    progress: 0.25,
    loadedBytes: 0,
    totalBytes: 0,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  const onExternalAbort = () => controller.abort();
  abortSignal?.addEventListener('abort', onExternalAbort);

  let rawBytes: Uint8Array;
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) {
      throw new Error(tGlobal('rom.errHttpStatus', { status: resp.status }));
    }
    const contentLen = Number(resp.headers.get('content-length') || '0');
    if (contentLen > MAX_ROM_BYTES) {
      throw new Error(tGlobal('rom.errDownloadLimit'));
    }
    const arrBuf = await resp.arrayBuffer();
    rawBytes = new Uint8Array(arrBuf);
    onProgress?.({
      stage: 'validating',
      fileName: suggestedName,
      progress: 0.85,
      loadedBytes: rawBytes.byteLength,
      totalBytes: contentLen || rawBytes.byteLength,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(abortSignal?.aborted ? tGlobal('rom.errCancelled') : tGlobal('rom.errTimeout'));
    }
    throw err instanceof Error ? err : new Error(tGlobal('rom.errNetwork'));
  } finally {
    clearTimeout(timeout);
    abortSignal?.removeEventListener('abort', onExternalAbort);
  }

  const item = await commitRomBytes(rawBytes, suggestedName, url);
  onProgress?.({
    stage: 'launching',
    fileName: item.fileName,
    progress: 1,
    loadedBytes: item.romBytes,
    totalBytes: item.romBytes,
  });
  return item;
}

export async function importLocalRomFile(uri: string, fileName: string): Promise<RomHistoryItem> {
  const file = new File(uri);
  const bytes = await file.bytes();
  return commitRomBytes(bytes, fileName, null);
}

export async function removeRomAndStates(item: RomHistoryItem): Promise<void> {
  const paths = [item.romPath, item.autoStatePath, item.quickStatePath, item.thumbnailPath];
  for (const p of paths) {
    if (!p) continue;
    try {
      const f = new File('file://' + p);
      if (f.exists) f.delete();
    } catch {
      // ignore missing files
    }
  }
  await deleteHistoryItem(item.id);
}

const STARTER_PACK_FLAG = 'starter_pack_v1_seeded';

/**
 * Installs the 12 curated open-source / freeware starter games bundled in the native app package.
 * When `force` is false (startup), runs once per installation so user deletions stay respected.
 */
export async function installStarterPackGames(force = false): Promise<number> {
  if (!force) {
    const already = await getMetaFlag(STARTER_PACK_FLAG);
    if (already === '1') return 0;
  }
  if (typeof NesEngine.installStarterPack !== 'function') return 0;

  const { romsDir, statesDir, thumbsDir } = ensureStorageDirs();
  const romsPath = stripFileScheme(romsDir.uri);
  const thumbsPath = stripFileScheme(thumbsDir.uri);
  const entries = await NesEngine.installStarterPack(romsPath, thumbsPath);
  if (!entries || entries.length === 0) return 0;

  const baseNow = Date.now();
  let added = 0;
  for (const entry of entries) {
    const existing = await findHistoryBySha256(entry.sha256);
    if (existing && fileExistsNativePath(existing.romPath)) {
      continue;
    }
    const autoStateFile = new File(statesDir, `${entry.sha256}.auto.state`);
    const quickStateFile = new File(statesDir, `${entry.sha256}.quick.state`);
    // Stagger timestamps by order so Twin Dragons sits cleanly on top followed by Apotris, Classic Kong, Gridlee...
    const ts = baseNow - entry.order * 60_000;
    const item: RomHistoryItem = {
      id: entry.sha256.slice(0, 16),
      sha256: entry.sha256,
      system: entry.system,
      title: entry.title,
      fileName: entry.fileName,
      romPath: entry.romPath,
      sourceUrl: null,
      mapper: entry.mapper,
      romBytes: entry.romBytes,
      thumbnailPath: entry.thumbnailPath || null,
      autoStatePath: stripFileScheme(autoStateFile.uri),
      quickStatePath: stripFileScheme(quickStateFile.uri),
      lastPlayedAt: ts,
      totalPlaySec: 0,
      createdAt: ts,
    };
    await upsertHistoryItem(item);
    added += 1;
  }

  await setMetaFlag(STARTER_PACK_FLAG, '1');
  return added;
}
