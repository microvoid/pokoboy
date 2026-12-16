import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n } from '../i18n';
import { downloadAndInstallRom, importLocalRomFile } from '../services/romService';
import type { DownloadProgressState, RomHistoryItem } from '../types';

interface ScannerScreenProps {
  initialUrl?: string;
  onClose: () => void;
  onRomReady: (item: RomHistoryItem) => void;
}

export function ScannerScreen({ initialUrl, onClose, onRomReady }: ScannerScreenProps) {
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [manualUrl, setManualUrl] = useState('');
  const [downloadState, setDownloadState] = useState<DownloadProgressState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const scanLockRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const runDownloadAndLaunch = useCallback(
    async (rawPayload: string) => {
      if (scanLockRef.current) return;
      scanLockRef.current = true;
      setErrorMsg(null);
      setShowUrlInput(false);

      const abort = new AbortController();
      abortRef.current = abort;

      try {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        const item = await downloadAndInstallRom(
          rawPayload,
          (state) => setDownloadState(state),
          abort.signal
        );
        // Zero confirmation: launch immediately!
        onRomReady(item);
      } catch (err: any) {
        setDownloadState(null);
        setErrorMsg(err?.message || t('scanner.downloadErrorFallback'));
        scanLockRef.current = false;
      } finally {
        abortRef.current = null;
      }
    },
    [onRomReady, t]
  );

  // Trigger instant download when launched via deep link (pokoboy://play?url=...)
  useEffect(() => {
    if (initialUrl) {
      runDownloadAndLaunch(initialUrl);
    }
  }, [initialUrl, runDownloadAndLaunch]);

  useEffect(() => {
    if (!initialUrl && permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [initialUrl, permission, requestPermission]);

  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (!data || scanLockRef.current) return;
    runDownloadAndLaunch(data);
  };

  const handleCancelDownload = () => {
    abortRef.current?.abort();
    setDownloadState(null);
    scanLockRef.current = false;
  };

  const handleLocalImport = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      setErrorMsg(null);
      const item = await importLocalRomFile(asset.uri, asset.name || 'game.nes');
      onRomReady(item);
    } catch (err: any) {
      setErrorMsg(err?.message || t('scanner.localErrorFallback'));
    }
  };

  const cameraGranted = Boolean(permission?.granted);

  return (
    <View style={styles.root}>
      {/* Live Native Camera Viewfinder */}
      {cameraGranted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={scanLockRef.current ? undefined : handleBarcodeScanned}
        />
      ) : (
        <View style={styles.cameraFallback}>
          <Ionicons name="camera-outline" size={44} color="#7A7A88" />
          <Text style={styles.fallbackTitle}>{t('scanner.permissionTitle')}</Text>
          <Text style={styles.fallbackSub}>{t('scanner.permissionSub')}</Text>
          <Pressable
            onPress={() => {
              if (permission?.canAskAgain) {
                requestPermission();
              } else {
                Linking.openSettings();
              }
            }}
            style={styles.permissionBtn}
          >
            <Text style={styles.permissionBtnText}>
              {permission?.canAskAgain ? t('scanner.permissionGrant') : t('scanner.permissionSettings')}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Dimmed Scrim + Top Bar */}
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => {
              abortRef.current?.abort();
              onClose();
            }}
            accessibilityLabel={t('scanner.closeA11y')}
            style={styles.circleBtn}
          >
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.topTitle}>{t('scanner.topTitle')}</Text>
          <Pressable
            onPress={() => setTorch((v) => !v)}
            disabled={!cameraGranted}
            accessibilityLabel={t('scanner.torchA11y')}
            style={[styles.circleBtn, !cameraGranted && { opacity: 0.35 }]}
          >
            <Ionicons name={torch ? 'flash' : 'flash-outline'} size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* Center Reticle */}
        {cameraGranted && !downloadState && (
          <View style={styles.reticleArea} pointerEvents="none">
            <View style={styles.reticleBox}>
              <View style={[styles.corner, styles.tl]} />
              <View style={[styles.corner, styles.tr]} />
              <View style={[styles.corner, styles.bl]} />
              <View style={[styles.corner, styles.br]} />
            </View>
            <Text style={styles.reticleHint}>{t('scanner.reticleHint')}</Text>
          </View>
        )}

        {/* Bottom Dock: Download Sheet OR Error Banner OR Utility Actions */}
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.bottomDock}
        >
          {downloadState && (
            <View style={styles.sheetCard} testID="download-progress-card">
              <View style={styles.sheetHeaderRow}>
                <ActivityIndicator color="#E05247" size="small" />
                <Text style={styles.sheetTitle} numberOfLines={1}>
                  {downloadState.stage === 'checking' &&
                    t('scanner.stageChecking', { file: downloadState.fileName })}
                  {downloadState.stage === 'downloading' &&
                    t('scanner.stageDownloading', { file: downloadState.fileName })}
                  {downloadState.stage === 'validating' &&
                    t('scanner.stageValidating', { file: downloadState.fileName })}
                  {downloadState.stage === 'launching' && t('scanner.stageLaunching')}
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${Math.round(downloadState.progress * 100)}%` },
                  ]}
                />
              </View>
              <View style={styles.sheetFooterRow}>
                <Text style={styles.sheetSub}>
                  {downloadState.loadedBytes > 0
                    ? `${Math.round(downloadState.loadedBytes / 1024)} KB`
                    : t('scanner.zeroConfirmHint')}
                </Text>
                <Pressable onPress={handleCancelDownload} hitSlop={8}>
                  <Text style={styles.cancelText}>{t('common.cancel')}</Text>
                </Pressable>
              </View>
            </View>
          )}

          {errorMsg && !downloadState && (
            <View style={styles.errorCard} testID="scan-error-card">
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle" size={18} color="#FCA5A5" />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
              <Pressable
                onPress={() => {
                  setErrorMsg(null);
                  scanLockRef.current = false;
                }}
                style={styles.retryBtn}
              >
                <Text style={styles.retryBtnText}>{t('scanner.retryScan')}</Text>
              </Pressable>
            </View>
          )}

          {showUrlInput && !downloadState && (
            <View style={styles.urlCard}>
              <TextInput
                value={manualUrl}
                onChangeText={setManualUrl}
                placeholder={t('scanner.urlPlaceholder')}
                placeholderTextColor="#7A7A88"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                autoFocus
                onSubmitEditing={() => {
                  if (manualUrl.trim()) runDownloadAndLaunch(manualUrl.trim());
                }}
                style={styles.urlInput}
              />
              <Pressable
                onPress={() => {
                  if (manualUrl.trim()) runDownloadAndLaunch(manualUrl.trim());
                }}
                style={styles.urlGoBtn}
              >
                <Text style={styles.urlGoText}>{t('scanner.urlSubmit')}</Text>
              </Pressable>
            </View>
          )}

          {!downloadState && (
            <View style={styles.utilityRow}>
              <Pressable
                onPress={() => setShowUrlInput((v) => !v)}
                testID="paste-url-pill"
                style={styles.utilityPill}
              >
                <Ionicons name="link-outline" size={16} color="#FFFFFF" />
                <Text style={styles.utilityPillText}>{t('scanner.pasteUrl')}</Text>
              </Pressable>
              <Pressable onPress={handleLocalImport} style={styles.utilityPill}>
                <Ionicons name="folder-open-outline" size={16} color="#FFFFFF" />
                <Text style={styles.utilityPillText}>{t('scanner.localFile')}</Text>
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#101116' },
  cameraFallback: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    gap: 12,
  },
  fallbackTitle: {
    color: '#F4F4F6',
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
  },
  fallbackSub: {
    color: '#9A9AA8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  permissionBtn: {
    marginTop: 8,
    backgroundColor: '#C8372D',
    paddingHorizontal: 20,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  circleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(18,18,24,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  reticleArea: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  reticleBox: {
    width: 236,
    height: 236,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: '#E05247',
    borderWidth: 4,
  },
  tl: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 12 },
  tr: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 12 },
  bl: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 12 },
  br: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 12 },
  reticleHint: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 13,
    backgroundColor: 'rgba(16,17,22,0.65)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    overflow: 'hidden',
  },
  bottomDock: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 12,
  },
  utilityRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  utilityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: 'rgba(26,27,34,0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  utilityPillText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '500',
  },
  sheetCard: {
    backgroundColor: '#1B1C22',
    borderRadius: 18,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetTitle: {
    flex: 1,
    color: '#F4F4F6',
    fontSize: 15,
    fontWeight: '600',
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: '#2E303A',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#E05247',
    borderRadius: 4,
  },
  sheetFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sheetSub: {
    color: '#9A9AA8',
    fontSize: 12.5,
  },
  cancelText: {
    color: '#FCA5A5',
    fontSize: 13.5,
    fontWeight: '600',
  },
  errorCard: {
    backgroundColor: '#2B181A',
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: '#692C30',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  errorText: {
    flex: 1,
    color: '#FECACA',
    fontSize: 13.5,
    lineHeight: 19,
  },
  retryBtn: {
    alignSelf: 'flex-end',
    backgroundColor: '#C8372D',
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  urlCard: {
    backgroundColor: '#1B1C22',
    borderRadius: 16,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  urlInput: {
    color: '#FFFFFF',
    backgroundColor: '#121318',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14,
  },
  urlGoBtn: {
    backgroundColor: '#C8372D',
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  urlGoText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
  },
});
