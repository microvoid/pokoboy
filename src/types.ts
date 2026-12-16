import type { GamepadLayoutMode, HapticStrength, RetroSystem } from '../modules/nes-engine';
import type { LanguagePreference } from './i18n';

export type { GamepadLayoutMode, LanguagePreference, RetroSystem };
export type OrientationLock = 'auto' | 'portrait' | 'landscape';

export interface RomHistoryItem {
  id: string;
  sha256: string;
  system: RetroSystem;
  title: string;
  fileName: string;
  romPath: string;
  sourceUrl: string | null;
  mapper: number;
  romBytes: number;
  thumbnailPath: string | null;
  autoStatePath: string;
  quickStatePath: string;
  lastPlayedAt: number;
  totalPlaySec: number;
  createdAt: number;
}

export interface PlayerPreferences {
  hapticStrength: HapticStrength;
  gamepadLayout: GamepadLayoutMode;
  language: LanguagePreference;
  showTurbo: boolean;
  orientationLock: OrientationLock;
  muted: boolean;
}

export interface DownloadProgressState {
  stage: 'checking' | 'downloading' | 'validating' | 'launching';
  fileName: string;
  progress: number; // 0..1
  loadedBytes: number;
  totalBytes: number;
}

export const SYSTEM_META: Record<
  RetroSystem,
  { label: string; shortLabel: string; coreName: string; supportsTurbo: boolean }
> = {
  nes:    { label: 'NES / FC',   shortLabel: 'NES',    coreName: 'FCEUmm',          supportsTurbo: true },
  gba:    { label: 'GBA',        shortLabel: 'GBA',    coreName: 'mGBA',            supportsTurbo: true },
  gbc:    { label: 'GBC',        shortLabel: 'GBC',    coreName: 'mGBA',            supportsTurbo: true },
  gb:     { label: 'GB',         shortLabel: 'GB',     coreName: 'mGBA',            supportsTurbo: true },
  snes:   { label: 'SNES / SFC', shortLabel: 'SNES',   coreName: 'Snes9x 2010',     supportsTurbo: false },
  md:     { label: 'MD / Sega',  shortLabel: 'MD',     coreName: 'Genesis Plus GX', supportsTurbo: false },
  arcade: { label: 'Arcade', shortLabel: 'ARCADE', coreName: 'FinalBurn Neo',   supportsTurbo: false },
};
