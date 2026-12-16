import * as ScreenOrientation from 'expo-screen-orientation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { NesEngine, NesPlayerView } from '../../modules/nes-engine';
import { QuickPauseSheet } from '../components/QuickPauseSheet';
import { useI18n } from '../i18n';
import { fileExistsNativePath, getExpectedThumbPath } from '../services/romService';
import { updatePlaySession } from '../storage/historyDb';
import type { OrientationLock, PlayerPreferences, RomHistoryItem } from '../types';

export interface PlayerDevControls {
  openPause: () => void;
  closePause: () => void;
  quickSave: () => void;
  exitToHistory: () => void;
}

interface PlayerScreenProps {
  item: RomHistoryItem;
  startFresh: boolean;
  preferences: PlayerPreferences;
  onUpdatePrefs: (patch: Partial<PlayerPreferences>) => void;
  onExit: () => void;
  devControlsRef?: React.MutableRefObject<PlayerDevControls | null>;
}

async function applyOrientationLock(lock: OrientationLock): Promise<void> {
  try {
    if (lock === 'portrait') {
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    } else if (lock === 'landscape') {
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
    } else {
      await ScreenOrientation.unlockAsync();
    }
  } catch {
    // Ignore unsupported devices
  }
}

export function PlayerScreen({
  item,
  startFresh,
  preferences,
  onUpdatePrefs,
  onExit,
  devControlsRef,
}: PlayerScreenProps) {
  const { locale, t } = useI18n();
  const [paused, setPaused] = useState(false);
  const [pauseMenuOpen, setPauseMenuOpen] = useState(false);
  const [editLayoutMode, setEditLayoutMode] = useState(false);
  const [hasQuickSave, setHasQuickSave] = useState(() =>
    fileExistsNativePath(item.quickStatePath)
  );
  const [toast, setToast] = useState<string | null>(null);

  const sessionStartRef = useRef(Date.now());
  const restoredOnceRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 1600);
  }, []);

  const persistAutoProgress = useCallback(async () => {
    try {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - sessionStartRef.current) / 1000));
      sessionStartRef.current = Date.now();
      await NesEngine.saveState(item.autoStatePath);
      const thumbPath = getExpectedThumbPath(item);
      const captured = await NesEngine.captureThumbnail(thumbPath);
      await updatePlaySession(item.id, elapsedSec, captured ? thumbPath : null);
    } catch {
      // Never block user exit
    }
  }, [item]);

  // Apply saved orientation preference during gameplay, restore portrait on exit
  useEffect(() => {
    applyOrientationLock(preferences.orientationLock);
  }, [preferences.orientationLock]);

  useEffect(() => {
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Auto-save & pause whenever app moves to background/inactive
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' || next === 'inactive') {
        setPaused(true);
        persistAutoProgress();
      }
    });
    return () => sub.remove();
  }, [persistAutoProgress]);

  // Android hardware back opens Quick Pause Sheet instead of abruptly killing the run
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (editLayoutMode) {
        setEditLayoutMode(false);
        setPaused(false);
        return true;
      }
      if (!pauseMenuOpen) {
        setPaused(true);
        setPauseMenuOpen(true);
        persistAutoProgress();
        return true;
      }
      setPauseMenuOpen(false);
      setPaused(false);
      return true;
    });
    return () => sub.remove();
  }, [editLayoutMode, pauseMenuOpen, persistAutoProgress]);

  const handleRomStatusChange = useCallback(
    async (e: { nativeEvent: { loaded: boolean; error?: string } }) => {
      if (!e.nativeEvent.loaded) {
        Alert.alert(t('player.loadErrorTitle'), e.nativeEvent.error || t('player.loadErrorFallback'), [
          { text: t('player.back'), onPress: onExit },
        ]);
        return;
      }
      if (!restoredOnceRef.current) {
        restoredOnceRef.current = true;
        if (!startFresh && fileExistsNativePath(item.autoStatePath)) {
          const ok = await NesEngine.loadState(item.autoStatePath);
          if (ok) showToast(t('player.toastRestored'));
        }
      }
    },
    [item.autoStatePath, onExit, showToast, startFresh, t]
  );

  const handlePauseRequested = useCallback(() => {
    setPaused(true);
    setPauseMenuOpen(true);
    persistAutoProgress();
  }, [persistAutoProgress]);

  const handleQuickSave = useCallback(async () => {
    const ok = await NesEngine.saveState(item.quickStatePath);
    if (ok) {
      setHasQuickSave(true);
      showToast(t('player.toastQuickSaved'));
    }
  }, [item.quickStatePath, showToast, t]);

  const handleQuickLoad = useCallback(async () => {
    const ok = await NesEngine.loadState(item.quickStatePath);
    if (ok) {
      setPauseMenuOpen(false);
      setPaused(false);
      showToast(t('player.toastQuickLoaded'));
    }
  }, [item.quickStatePath, showToast, t]);

  const handleResetGame = useCallback(() => {
    Alert.alert(t('player.resetTitle'), t('player.resetMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('player.resetConfirm'),
        style: 'destructive',
        onPress: async () => {
          await NesEngine.resetGame();
          setPauseMenuOpen(false);
          setPaused(false);
        },
      },
    ]);
  }, [t]);

  const handleRotateRequested = useCallback(() => {
    const next: OrientationLock =
      preferences.orientationLock === 'landscape' ? 'portrait' : 'landscape';
    onUpdatePrefs({ orientationLock: next });
  }, [onUpdatePrefs, preferences.orientationLock]);

  const handleExitToHistory = useCallback(async () => {
    setPauseMenuOpen(false);
    setPaused(true);
    await persistAutoProgress();
    await NesEngine.unloadRom();
    onExit();
  }, [onExit, persistAutoProgress]);

  useEffect(() => {
    if (!devControlsRef) return;
    devControlsRef.current = {
      openPause: handlePauseRequested,
      closePause: () => {
        setPauseMenuOpen(false);
        setPaused(false);
      },
      quickSave: handleQuickSave,
      exitToHistory: handleExitToHistory,
    };
    return () => {
      devControlsRef.current = null;
    };
  }, [devControlsRef, handleExitToHistory, handlePauseRequested, handleQuickSave]);

  return (
    <View style={styles.root}>
      <StatusBar hidden animated />

      <NesPlayerView
        style={StyleSheet.absoluteFill}
        romPath={item.romPath}
        systemType={item.system}
        gamepadLayout={preferences.gamepadLayout}
        locale={locale}
        paused={paused}
        muted={preferences.muted}
        hapticStrength={preferences.hapticStrength}
        showTurbo={preferences.showTurbo}
        editLayoutMode={editLayoutMode}
        onPauseRequested={handlePauseRequested}
        onQuickSaveRequested={handleQuickSave}
        onRotateRequested={handleRotateRequested}
        onLayoutEditFinished={() => {
          setEditLayoutMode(false);
          setPaused(false);
        }}
        onRomStatusChange={handleRomStatusChange}
      />

      {toast && (
        <View style={styles.toastWrap} pointerEvents="none">
          <View style={styles.toastPill}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        </View>
      )}

      <QuickPauseSheet
        visible={pauseMenuOpen}
        item={item}
        hasQuickSave={hasQuickSave}
        preferences={preferences}
        onResume={() => {
          setPauseMenuOpen(false);
          setPaused(false);
        }}
        onQuickSave={handleQuickSave}
        onQuickLoad={handleQuickLoad}
        onResetGame={handleResetGame}
        onEditLayout={() => {
          setPauseMenuOpen(false);
          setPaused(true);
          setEditLayoutMode(true);
        }}
        onUpdatePrefs={onUpdatePrefs}
        onExitToHistory={handleExitToHistory}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#121216',
  },
  toastWrap: {
    position: 'absolute',
    top: 56,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  toastPill: {
    backgroundColor: 'rgba(20, 21, 26, 0.9)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  toastText: {
    color: '#F4F4F6',
    fontSize: 13,
    fontWeight: '600',
  },
});
