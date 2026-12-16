import { Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import type { PlayerPreferences, RetroSystem, RomHistoryItem } from '../types';

const DB_NAME = 'nes_pocket.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS rom_history (
          id TEXT PRIMARY KEY NOT NULL,
          sha256 TEXT UNIQUE NOT NULL,
          system TEXT NOT NULL DEFAULT 'nes',
          title TEXT NOT NULL,
          fileName TEXT NOT NULL,
          romPath TEXT NOT NULL,
          sourceUrl TEXT,
          mapper INTEGER NOT NULL DEFAULT 0,
          romBytes INTEGER NOT NULL DEFAULT 0,
          thumbnailPath TEXT,
          autoStatePath TEXT NOT NULL,
          quickStatePath TEXT NOT NULL,
          lastPlayedAt INTEGER NOT NULL,
          totalPlaySec INTEGER NOT NULL DEFAULT 0,
          createdAt INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS preferences (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);
      // Safe migration for existing installs created before multi-system support
      try {
        await db.execAsync(`ALTER TABLE rom_history ADD COLUMN system TEXT NOT NULL DEFAULT 'nes';`);
      } catch {
        // Column already exists
      }
      return db;
    })();
  }
  return dbPromise;
}

function reanchorDocumentPath(stored: string | null): string | null {
  if (!stored) return null;
  const marker = '/Documents/';
  const idx = stored.indexOf(marker);
  if (idx < 0) return stored;
  const rel = stored.slice(idx + marker.length);
  const docUri = Paths.document.uri;
  const docPath = docUri.startsWith('file://') ? decodeURIComponent(docUri.slice(7)) : docUri;
  const base = docPath.endsWith('/') ? docPath : `${docPath}/`;
  return `${base}${rel}`;
}

function normalizeRow(row: RomHistoryItem): RomHistoryItem {
  const valid: RetroSystem[] = ['nes', 'gba', 'gbc', 'gb', 'snes', 'md', 'arcade'];
  const sys = valid.includes(row.system) ? row.system : 'nes';
  return {
    ...row,
    system: sys,
    romPath: reanchorDocumentPath(row.romPath) || row.romPath,
    thumbnailPath: reanchorDocumentPath(row.thumbnailPath),
    autoStatePath: reanchorDocumentPath(row.autoStatePath) || row.autoStatePath,
    quickStatePath: reanchorDocumentPath(row.quickStatePath) || row.quickStatePath,
  };
}

export async function listHistory(): Promise<RomHistoryItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<RomHistoryItem>(
    'SELECT * FROM rom_history ORDER BY lastPlayedAt DESC'
  );
  return rows.map(normalizeRow);
}

export async function findHistoryBySha256(sha256: string): Promise<RomHistoryItem | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<RomHistoryItem>(
    'SELECT * FROM rom_history WHERE sha256 = ?',
    [sha256]
  );
  return row ? normalizeRow(row) : null;
}

export async function findHistoryBySourceUrl(url: string): Promise<RomHistoryItem | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<RomHistoryItem>(
    'SELECT * FROM rom_history WHERE sourceUrl = ? ORDER BY lastPlayedAt DESC LIMIT 1',
    [url]
  );
  return row ? normalizeRow(row) : null;
}

export async function upsertHistoryItem(item: RomHistoryItem): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO rom_history (
      id, sha256, system, title, fileName, romPath, sourceUrl, mapper, romBytes,
      thumbnailPath, autoStatePath, quickStatePath, lastPlayedAt, totalPlaySec, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sha256) DO UPDATE SET
      system = excluded.system,
      sourceUrl = COALESCE(excluded.sourceUrl, rom_history.sourceUrl),
      lastPlayedAt = excluded.lastPlayedAt,
      romPath = excluded.romPath`,
    [
      item.id,
      item.sha256,
      item.system || 'nes',
      item.title,
      item.fileName,
      item.romPath,
      item.sourceUrl,
      item.mapper,
      item.romBytes,
      item.thumbnailPath,
      item.autoStatePath,
      item.quickStatePath,
      item.lastPlayedAt,
      item.totalPlaySec,
      item.createdAt,
    ]
  );
}

export async function updatePlaySession(
  id: string,
  addedSeconds: number,
  thumbnailPath: string | null
): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await db.runAsync(
    `UPDATE rom_history
     SET lastPlayedAt = ?,
         totalPlaySec = totalPlaySec + ?,
         thumbnailPath = COALESCE(?, thumbnailPath)
     WHERE id = ?`,
    [now, Math.max(0, Math.round(addedSeconds)), thumbnailPath, id]
  );
}

export async function renameHistoryItem(id: string, title: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE rom_history SET title = ? WHERE id = ?', [title.trim(), id]);
}

export async function deleteHistoryItem(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM rom_history WHERE id = ?', [id]);
}

const DEFAULT_PREFS: PlayerPreferences = {
  hapticStrength: 'strong',
  gamepadLayout: 'unified4',
  language: 'auto',
  showTurbo: true,
  orientationLock: 'auto',
  muted: false,
};

export async function loadPreferences(): Promise<PlayerPreferences> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM preferences WHERE key = ?',
    ['player_prefs']
  );
  if (!row) return { ...DEFAULT_PREFS };
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(row.value) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export async function savePreferences(prefs: PlayerPreferences): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO preferences (key, value) VALUES ('player_prefs', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [JSON.stringify(prefs)]
  );
}

export async function getMetaFlag(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM preferences WHERE key = ?',
    [key]
  );
  return row ? row.value : null;
}

export async function setMetaFlag(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO preferences (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  );
}
