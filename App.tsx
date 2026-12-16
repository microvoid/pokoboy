import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NesEngine } from './modules/nes-engine';
import { I18nProvider, resolveLocale } from './src/i18n';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { PlayerScreen, type PlayerDevControls } from './src/screens/PlayerScreen';
import { ScannerScreen } from './src/screens/ScannerScreen';
import { installStarterPackGames, normalizeScannedPayload } from './src/services/romService';
import { listHistory, loadPreferences, savePreferences } from './src/storage/historyDb';
import type { PlayerPreferences, RomHistoryItem } from './src/types';

type ActiveRoute =
  | { name: 'history' }
  | { name: 'scanner'; initialUrl?: string }
  | { name: 'player'; item: RomHistoryItem; startFresh: boolean };

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>({ name: 'history' });
  const [history, setHistory] = useState<RomHistoryItem[]>([]);
  const [prefs, setPrefs] = useState<PlayerPreferences>({
    hapticStrength: 'strong',
    gamepadLayout: 'unified4',
    language: 'auto',
    showTurbo: true,
    orientationLock: 'auto',
    muted: false,
  });

  const resolvedLocale = useMemo(() => resolveLocale(prefs.language), [prefs.language]);

  const refreshHistory = useCallback(async () => {
    const rows = await listHistory();
    setHistory(rows);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await installStarterPackGames(false).catch(() => {});
      if (active) await refreshHistory();
    })();
    loadPreferences().then(setPrefs).catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshHistory]);

  // Support deep links (nespocket://play?url=https://.../game.nes)
  useEffect(() => {
    const handleIncomingUrl = (url: string | null | undefined) => {
      if (!url) return;
      const romUrl = normalizeScannedPayload(url);
      if (romUrl) {
        setRoute({ name: 'scanner', initialUrl: romUrl });
      }
    };
    Linking.getInitialURL().then(handleIncomingUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => handleIncomingUrl(url));
    return () => sub.remove();
  }, []);

  const devControlsRef = useRef<PlayerDevControls | null>(null);

  const handleUpdatePrefs = useCallback((patch: Partial<PlayerPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next).catch(() => {});
      return next;
    });
  }, []);

  // __DEV__ only local E2E harness hook (inactive unless local acceptance harness runs on :8788)
  useEffect(() => {
    if (!__DEV__) return;
    let alive = true;
    const timer = setInterval(async () => {
      if (!alive) return;
      try {
        const res = await fetch('http://127.0.0.1:8788/next');
        if (res.status !== 200) return;
        const msg = await res.json();
        if (!msg || !msg.cmd) return;
        if (msg.cmd === 'scan_url' && typeof msg.url === 'string') {
          setRoute({ name: 'scanner', initialUrl: msg.url });
        } else if (msg.cmd === 'open_scanner') {
          setRoute({ name: 'scanner' });
        } else if (msg.cmd === 'close_scanner') {
          setRoute({ name: 'history' });
        } else if (msg.cmd === 'open_pause') {
          devControlsRef.current?.openPause();
        } else if (msg.cmd === 'close_pause') {
          devControlsRef.current?.closePause();
        } else if (msg.cmd === 'quick_save') {
          devControlsRef.current?.quickSave();
        } else if (msg.cmd === 'exit_player') {
          devControlsRef.current?.exitToHistory();
        } else if (msg.cmd === 'set_orientation' && msg.value) {
          handleUpdatePrefs({ orientationLock: msg.value });
        } else if (msg.cmd === 'set_gamepad_layout' && msg.value) {
          handleUpdatePrefs({ gamepadLayout: msg.value });
        } else if (msg.cmd === 'set_language' && msg.value) {
          handleUpdatePrefs({ language: msg.value });
        } else if (msg.cmd === 'play_index' && typeof msg.index === 'number') {
          const rows = await listHistory();
          const chosen = rows[msg.index];
          if (chosen) {
            setRoute({ name: 'player', item: chosen, startFresh: false });
          }
        } else if (msg.cmd === 'rec_start' && typeof msg.path === 'string') {
          NesEngine.startDebugRecording?.(msg.path).catch(() => {});
        } else if (msg.cmd === 'rec_stop') {
          NesEngine.stopDebugRecording?.().catch(() => {});
        }
      } catch {
        // Harness server not running — silent no-op
      }
    }, 350);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [handleUpdatePrefs]);

  const handleRomReady = useCallback(
    async (item: RomHistoryItem) => {
      await refreshHistory();
      setRoute({ name: 'player', item, startFresh: false });
    },
    [refreshHistory]
  );

  return (
    <SafeAreaProvider>
      <I18nProvider locale={resolvedLocale}>
        <StatusBar style="auto" />
        {route.name === 'history' && (
          <HistoryScreen
            items={history}
            onOpenScanner={(initialUrl) => setRoute({ name: 'scanner', initialUrl })}
            onPlayRom={(item, startFresh) => setRoute({ name: 'player', item, startFresh })}
            onRefresh={refreshHistory}
            onRestoreStarterPack={async () => {
              await installStarterPackGames(true);
              await refreshHistory();
            }}
          />
        )}

        {route.name === 'scanner' && (
          <ScannerScreen
            initialUrl={route.initialUrl}
            onClose={() => setRoute({ name: 'history' })}
            onRomReady={handleRomReady}
          />
        )}

        {route.name === 'player' && (
          <PlayerScreen
            item={route.item}
            startFresh={route.startFresh}
            preferences={prefs}
            onUpdatePrefs={handleUpdatePrefs}
            devControlsRef={devControlsRef}
            onExit={async () => {
              await refreshHistory();
              setRoute({ name: 'history' });
            }}
          />
        )}
      </I18nProvider>
    </SafeAreaProvider>
  );
}
