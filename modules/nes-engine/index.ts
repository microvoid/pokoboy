import { requireNativeModule, requireNativeViewManager } from 'expo-modules-core';
import type { ViewProps } from 'react-native';

export type HapticStrength = 'strong' | 'light' | 'off';
export type RetroSystem = 'nes' | 'gba' | 'gbc' | 'gb' | 'snes' | 'md' | 'arcade';
export type GamepadLayoutMode = 'unified4' | 'auto' | 'two' | 'six';

export interface NesPlayerViewProps extends ViewProps {
  romPath: string;
  systemType?: RetroSystem | 'auto';
  gamepadLayout?: GamepadLayoutMode;
  locale?: 'zh-CN' | 'en';
  paused?: boolean;
  muted?: boolean;
  hapticStrength?: HapticStrength;
  showTurbo?: boolean;
  editLayoutMode?: boolean;
  onPauseRequested?: (event: { nativeEvent: { reason?: string } }) => void;
  onQuickSaveRequested?: () => void;
  onRotateRequested?: () => void;
  onHardwareControllerChange?: (event: {
    nativeEvent: { connected: boolean; name: string };
  }) => void;
  onLayoutEditFinished?: () => void;
  onRomStatusChange?: (event: {
    nativeEvent: { loaded: boolean; path: string; system?: string; core?: string; error?: string };
  }) => void;
}

export interface BundledStarterRom {
  sha256: string;
  system: RetroSystem;
  title: string;
  fileName: string;
  romPath: string;
  thumbnailPath: string;
  mapper: number;
  romBytes: number;
  order: number;
}

interface NesEngineNativeModule {
  saveState(filePath: string): Promise<boolean>;
  loadState(filePath: string): Promise<boolean>;
  captureThumbnail(filePath: string): Promise<boolean>;
  resetGame(): Promise<boolean>;
  unloadRom(): Promise<boolean>;
  installStarterPack(romsDir: string, thumbsDir: string): Promise<BundledStarterRom[]>;
  setDebugHardwarePad?: (mask: number) => void;
  startDebugRecording?: (filePath: string) => Promise<boolean>;
  stopDebugRecording?: () => Promise<boolean>;
}

export const NesEngine = requireNativeModule<NesEngineNativeModule>('NesEngine');
export const NesPlayerView = requireNativeViewManager<NesPlayerViewProps>('NesEngine');

export const NES_BTN = {
  B: 1 << 0,
  Y: 1 << 1,
  SELECT: 1 << 2,
  COIN: 1 << 2,
  START: 1 << 3,
  UP: 1 << 4,
  DOWN: 1 << 5,
  LEFT: 1 << 6,
  RIGHT: 1 << 7,
  A: 1 << 8,
  TURBO_B: 1 << 9,
  TURBO_A: 1 << 10,
  X: 1 << 11,
  L: 1 << 12,
  R: 1 << 13,
  L2: 1 << 14,
  R2: 1 << 15,
} as const;
