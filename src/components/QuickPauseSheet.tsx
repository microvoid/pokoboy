import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  type LayoutChangeEvent,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { GamepadLayoutMode, HapticStrength } from '../../modules/nes-engine';
import { useI18n, type I18nKey } from '../i18n';
import { fileExistsNativePath } from '../services/romService';
import { usePalette } from '../theme';
import {
  SYSTEM_META,
  type LanguagePreference,
  type OrientationLock,
  type PlayerPreferences,
  type RomHistoryItem,
} from '../types';

interface QuickPauseSheetProps {
  visible: boolean;
  item: RomHistoryItem;
  hasQuickSave: boolean;
  preferences: PlayerPreferences;
  onResume: () => void;
  onQuickSave: () => void;
  onQuickLoad: () => void;
  onResetGame: () => void;
  onEditLayout: () => void;
  onUpdatePrefs: (patch: Partial<PlayerPreferences>) => void;
  onExitToHistory: () => void;
}

const LAYOUT_OPTIONS: { value: GamepadLayoutMode; labelKey: I18nKey }[] = [
  { value: 'unified4', labelKey: 'pause.layout4' },
  { value: 'auto', labelKey: 'pause.layoutAuto' },
  { value: 'two', labelKey: 'pause.layout2' },
  { value: 'six', labelKey: 'pause.layout6' },
];

const HAPTIC_OPTIONS: { value: HapticStrength; labelKey: I18nKey }[] = [
  { value: 'strong', labelKey: 'pause.hapticsStrong' },
  { value: 'light', labelKey: 'pause.hapticsLight' },
  { value: 'off', labelKey: 'pause.hapticsOff' },
];

const ORIENTATION_OPTIONS: { value: OrientationLock; labelKey: I18nKey }[] = [
  { value: 'auto', labelKey: 'pause.orientationAuto' },
  { value: 'portrait', labelKey: 'pause.orientationPortrait' },
  { value: 'landscape', labelKey: 'pause.orientationLandscape' },
];

const LANGUAGE_OPTIONS: { value: LanguagePreference; labelKey: I18nKey }[] = [
  { value: 'auto', labelKey: 'pause.languageAuto' },
  { value: 'zh-CN', labelKey: 'pause.languageZh' },
  { value: 'en', labelKey: 'pause.languageEn' },
];

const ENTER_SHEET_MS = 270;
const ENTER_BACKDROP_MS = 210;
const EXIT_SHEET_MS = 190;
const EXIT_BACKDROP_MS = 165;
const REDUCE_ENTER_MS = 160;
const REDUCE_EXIT_MS = 120;
const EASE_ENTER = Easing.bezier(0.22, 1, 0.36, 1);
const EASE_EXIT = Easing.bezier(0.4, 0, 1, 1);

export function QuickPauseSheet({
  visible,
  item,
  hasQuickSave,
  preferences,
  onResume,
  onQuickSave,
  onQuickLoad,
  onResetGame,
  onEditLayout,
  onUpdatePrefs,
  onExitToHistory,
}: QuickPauseSheetProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const [modalVisible, setModalVisible] = useState(false);

  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const sheetTranslateY = useRef(new Animated.Value(0)).current;
  const sheetOpacity = useRef(new Animated.Value(1)).current;

  const visibleRef = useRef(visible);
  const modalVisibleRef = useRef(false);
  const reduceMotionRef = useRef(false);
  const sheetHeightRef = useRef(0);
  const pendingOpenRef = useRef(false);
  const hasPresentedRef = useRef(false);
  const windowHeightRef = useRef(windowHeight);
  windowHeightRef.current = windowHeight;
  const onResumeRef = useRef(onResume);
  onResumeRef.current = onResume;

  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const runOpenAnimation = useCallback(
    (startOffset: number | null) => {
      animRef.current?.stop();
      hasPresentedRef.current = true;

      if (reduceMotionRef.current) {
        if (startOffset !== null) {
          sheetTranslateY.setValue(0);
          sheetOpacity.setValue(0);
        }
        animRef.current = Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: REDUCE_ENTER_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(sheetOpacity, {
            toValue: 1,
            duration: REDUCE_ENTER_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(sheetTranslateY, {
            toValue: 0,
            duration: REDUCE_ENTER_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]);
      } else {
        if (startOffset !== null) {
          sheetTranslateY.setValue(startOffset);
          sheetOpacity.setValue(1);
        }
        animRef.current = Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: ENTER_BACKDROP_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(sheetTranslateY, {
            toValue: 0,
            duration: ENTER_SHEET_MS,
            easing: EASE_ENTER,
            useNativeDriver: true,
          }),
          Animated.timing(sheetOpacity, {
            toValue: 1,
            duration: 120,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]);
      }

      animRef.current.start();
    },
    [backdropOpacity, sheetOpacity, sheetTranslateY]
  );

  // Track OS Reduce Motion / Remove Animations accessibility preference
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) reduceMotionRef.current = enabled;
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      reduceMotionRef.current = enabled;
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  // Cleanup any in-flight animation / timer on unmount
  useEffect(() => {
    return () => {
      clearFallbackTimer();
      animRef.current?.stop();
    };
  }, [clearFallbackTimer]);

  // Orchestrate decoupled backdrop fade + sheet slide across open / close / mid-flight interruption
  useEffect(() => {
    visibleRef.current = visible;
    clearFallbackTimer();
    animRef.current?.stop();

    if (visible) {
      if (!modalVisibleRef.current) {
        const offscreenY = Math.max(windowHeightRef.current, 640);
        backdropOpacity.setValue(0);
        if (reduceMotionRef.current) {
          sheetTranslateY.setValue(0);
          sheetOpacity.setValue(0);
        } else {
          sheetTranslateY.setValue(offscreenY);
          sheetOpacity.setValue(1);
        }
        pendingOpenRef.current = true;
        hasPresentedRef.current = false;
        modalVisibleRef.current = true;
        setModalVisible(true);

        // Safety fallback in case native layout callback is delayed
        fallbackTimerRef.current = setTimeout(() => {
          fallbackTimerRef.current = null;
          if (pendingOpenRef.current && visibleRef.current) {
            pendingOpenRef.current = false;
            const fallbackH =
              sheetHeightRef.current > 0
                ? sheetHeightRef.current
                : Math.min(windowHeightRef.current * 0.78, 600);
            runOpenAnimation(fallbackH);
          }
        }, 64);
      } else {
        // Interrupted mid-close: reverse seamlessly from current values back to open
        pendingOpenRef.current = false;
        runOpenAnimation(null);
      }
      return;
    }

    // Closing path
    pendingOpenRef.current = false;
    if (!modalVisibleRef.current) return;

    if (!hasPresentedRef.current) {
      modalVisibleRef.current = false;
      setModalVisible(false);
      return;
    }

    const targetY =
      sheetHeightRef.current > 0
        ? sheetHeightRef.current + 24
        : Math.max(windowHeightRef.current, 640);

    const exitAnim = reduceMotionRef.current
      ? Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: REDUCE_EXIT_MS,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(sheetOpacity, {
            toValue: 0,
            duration: REDUCE_EXIT_MS,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
        ])
      : Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: EXIT_BACKDROP_MS,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(sheetTranslateY, {
            toValue: targetY,
            duration: EXIT_SHEET_MS,
            easing: EASE_EXIT,
            useNativeDriver: true,
          }),
        ]);

    animRef.current = exitAnim;
    exitAnim.start(({ finished }) => {
      if (finished && !visibleRef.current) {
        hasPresentedRef.current = false;
        modalVisibleRef.current = false;
        setModalVisible(false);
      }
    });
  }, [backdropOpacity, clearFallbackTimer, runOpenAnimation, sheetOpacity, sheetTranslateY, visible]);

  const handleSheetLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      if (h > 0) {
        sheetHeightRef.current = h;
        if (pendingOpenRef.current && visibleRef.current) {
          pendingOpenRef.current = false;
          clearFallbackTimer();
          runOpenAnimation(h);
        }
      }
    },
    [clearFallbackTimer, runOpenAnimation]
  );

  const snapBackToOpen = useCallback(() => {
    if (!visibleRef.current) return;
    animRef.current?.stop();
    animRef.current = Animated.parallel([
      Animated.timing(sheetTranslateY, {
        toValue: 0,
        duration: 180,
        easing: EASE_ENTER,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    animRef.current.start();
  }, [backdropOpacity, sheetTranslateY]);

  const snapBackRef = useRef(snapBackToOpen);
  snapBackRef.current = snapBackToOpen;

  // Non-greedy swipe-down-to-dismiss on the top handle + header zone (never fights ScrollView)
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        visibleRef.current && g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
      onPanResponderGrant: () => {
        animRef.current?.stop();
      },
      onPanResponderMove: (_, g) => {
        const dy = Math.max(0, g.dy);
        const h = Math.max(sheetHeightRef.current, 280);
        sheetTranslateY.setValue(dy);
        backdropOpacity.setValue(Math.max(0, 1 - dy / h));
      },
      onPanResponderRelease: (_, g) => {
        const dy = Math.max(0, g.dy);
        const h = Math.max(sheetHeightRef.current, 280);
        if (dy > Math.min(110, h * 0.25) || g.vy > 0.65) {
          onResumeRef.current();
        } else {
          snapBackRef.current();
        }
      },
      onPanResponderTerminate: () => {
        snapBackRef.current();
      },
    })
  ).current;

  const hasThumb = item.thumbnailPath && fileExistsNativePath(item.thumbnailPath);
  const sysMeta = SYSTEM_META[item.system] ?? SYSTEM_META.nes;
  const isTwoButtonActive =
    preferences.gamepadLayout === 'two' ||
    (preferences.gamepadLayout === 'auto' && sysMeta.supportsTurbo);
  const subMetaText =
    item.system === 'nes'
      ? t('pause.subMetaNes', { mapper: item.mapper })
      : t('pause.subMetaGeneric', { system: sysMeta.shortLabel, core: sysMeta.coreName });

  const bottomPadding =
    Platform.OS === 'ios' ? Math.max(insets.bottom, 26) : Math.max(insets.bottom + 12, 26);
  const leftPadding = Math.max(20, insets.left + 12);
  const rightPadding = Math.max(20, insets.right + 12);

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={() => {
        if (visibleRef.current) onResumeRef.current();
      }}
    >
      {modalVisible ? (
        <View style={styles.modalRoot} pointerEvents={visible ? 'auto' : 'none'}>
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, styles.backdropScrim, { opacity: backdropOpacity }]}
          />
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onResume}
            accessibilityRole="button"
            accessibilityLabel={t('pause.closeA11y')}
          />
          <Animated.View
            onLayout={handleSheetLayout}
            style={[
              styles.sheet,
              {
                backgroundColor: palette.bg,
                borderColor: palette.separator,
                paddingBottom: bottomPadding,
                paddingLeft: leftPadding,
                paddingRight: rightPadding,
                opacity: sheetOpacity,
                transform: [{ translateY: sheetTranslateY }],
              },
            ]}
          >
            {/* Swipe-to-dismiss handle + fixed Cartridge Header */}
            <View {...panResponder.panHandlers}>
              <View style={styles.handleHitArea}>
                <View style={[styles.handle, { backgroundColor: palette.textMuted }]} />
              </View>
              <View style={styles.headerRow}>
                {hasThumb ? (
                  <Image
                    source={{ uri: `file://${item.thumbnailPath}?v=${item.lastPlayedAt}` }}
                    style={styles.thumb}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={[styles.thumb, styles.thumbFallback]}>
                    <Ionicons name="game-controller" size={20} color="#7A8699" />
                  </View>
                )}
                <View style={styles.headerMeta}>
                  <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <View style={styles.statusRow}>
                    <View style={[styles.statusDot, { backgroundColor: palette.success }]} />
                    <Text style={[styles.subMeta, { color: palette.textSecondary }]}>
                      {subMetaText}
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={onResume}
                  hitSlop={10}
                  accessibilityLabel={t('pause.closeA11y')}
                  style={[styles.closeCircle, { backgroundColor: palette.surfaceSecondary }]}
                >
                  <Ionicons name="close" size={18} color={palette.textSecondary} />
                </Pressable>
              </View>
            </View>

            <ScrollView bounces={false} showsVerticalScrollIndicator={false}>

            {/* Primary CTA: Resume */}
            <Pressable
              onPress={onResume}
              testID="pause-resume-button"
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: palette.accent, opacity: pressed ? 0.86 : 1 },
              ]}
            >
              <Ionicons name="play" size={16} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>{t('pause.resume')}</Text>
            </Pressable>

            {/* Quick State Row */}
            <View style={styles.quickRow}>
              <Pressable
                onPress={onQuickSave}
                style={({ pressed }) => [
                  styles.quickBtn,
                  { backgroundColor: palette.surface, opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <Ionicons name="download-outline" size={17} color={palette.text} />
                <Text style={[styles.quickBtnText, { color: palette.text }]}>
                  {t('pause.quickSave')}
                </Text>
              </Pressable>
              <Pressable
                onPress={onQuickLoad}
                disabled={!hasQuickSave}
                style={({ pressed }) => [
                  styles.quickBtn,
                  {
                    backgroundColor: palette.surface,
                    opacity: !hasQuickSave ? 0.42 : pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Ionicons name="reload-outline" size={17} color={palette.text} />
                <Text style={[styles.quickBtnText, { color: palette.text }]}>
                  {t('pause.quickLoad')}
                </Text>
              </Pressable>
              <Pressable
                onPress={onResetGame}
                style={({ pressed }) => [
                  styles.quickBtn,
                  { backgroundColor: palette.surface, opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <Ionicons name="refresh-outline" size={17} color={palette.text} />
                <Text style={[styles.quickBtnText, { color: palette.text }]}>
                  {t('pause.restart')}
                </Text>
              </Pressable>
            </View>

            {/* Focused Tactile Settings Group */}
            <View style={[styles.group, { backgroundColor: palette.surface }]}>
              <View style={styles.controlRow}>
                <Text style={[styles.controlLabel, { color: palette.text }]}>
                  {t('pause.layoutLabel')}
                </Text>
                <View style={[styles.segmented, { backgroundColor: palette.surfaceSecondary }]}>
                  {LAYOUT_OPTIONS.map((opt) => {
                    const active = preferences.gamepadLayout === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => onUpdatePrefs({ gamepadLayout: opt.value })}
                        style={[
                          styles.segItemCompact,
                          active && { backgroundColor: palette.accent },
                        ]}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          {t(opt.labelKey)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.divider, { backgroundColor: palette.separator }]} />

              <View style={styles.controlRow}>
                <Text style={[styles.controlLabel, { color: palette.text }]}>
                  {t('pause.hapticsLabel')}
                </Text>
                <View style={[styles.segmented, { backgroundColor: palette.surfaceSecondary }]}>
                  {HAPTIC_OPTIONS.map((opt) => {
                    const active = preferences.hapticStrength === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => onUpdatePrefs({ hapticStrength: opt.value })}
                        style={[styles.segItem, active && { backgroundColor: palette.accent }]}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          {t(opt.labelKey)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.divider, { backgroundColor: palette.separator }]} />

              <Pressable
                onPress={onEditLayout}
                style={({ pressed }) => [styles.controlRow, { opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[styles.controlLabel, { color: palette.text }]}>
                  {t('pause.editLayoutLabel')}
                </Text>
                <View style={styles.chevronRow}>
                  <Text style={[styles.controlHint, { color: palette.textMuted }]}>
                    {t('pause.editLayoutHint')}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
                </View>
              </Pressable>

              {isTwoButtonActive && (
                <>
                  <View style={[styles.divider, { backgroundColor: palette.separator }]} />

                  <View style={styles.controlRow}>
                    <Text style={[styles.controlLabel, { color: palette.text }]}>
                      {t('pause.turboLabel')}
                    </Text>
                    <Switch
                      value={preferences.showTurbo}
                      onValueChange={(v) => onUpdatePrefs({ showTurbo: v })}
                      trackColor={{ false: palette.surfaceSecondary, true: palette.accent }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                </>
              )}

              <View style={[styles.divider, { backgroundColor: palette.separator }]} />

              <View style={styles.controlRow}>
                <Text style={[styles.controlLabel, { color: palette.text }]}>
                  {t('pause.orientationLabel')}
                </Text>
                <View style={[styles.segmented, { backgroundColor: palette.surfaceSecondary }]}>
                  {ORIENTATION_OPTIONS.map((opt) => {
                    const active = preferences.orientationLock === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => onUpdatePrefs({ orientationLock: opt.value })}
                        style={[
                          styles.segItemCompact,
                          active && { backgroundColor: palette.accent },
                        ]}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          {t(opt.labelKey)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.divider, { backgroundColor: palette.separator }]} />

              <View style={styles.controlRow}>
                <Text style={[styles.controlLabel, { color: palette.text }]}>
                  {t('pause.languageLabel')}
                </Text>
                <View style={[styles.segmented, { backgroundColor: palette.surfaceSecondary }]}>
                  {LANGUAGE_OPTIONS.map((opt) => {
                    const active = preferences.language === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => onUpdatePrefs({ language: opt.value })}
                        style={[styles.segItem, active && { backgroundColor: palette.accent }]}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          {t(opt.labelKey)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.divider, { backgroundColor: palette.separator }]} />

              <View style={styles.controlRow}>
                <Text style={[styles.controlLabel, { color: palette.text }]}>
                  {t('pause.muteLabel')}
                </Text>
                <Switch
                  value={preferences.muted}
                  onValueChange={(v) => onUpdatePrefs({ muted: v })}
                  trackColor={{ false: palette.surfaceSecondary, true: palette.accent }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>

            {/* Clean Native Destructive Exit Action */}
            <Pressable
              onPress={onExitToHistory}
              testID="pause-exit-button"
              style={({ pressed }) => [
                styles.exitBtn,
                { backgroundColor: palette.surface, opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Text style={[styles.exitBtnText, { color: palette.danger }]}>
                {t('pause.exitToHistory')}
              </Text>
            </Pressable>
            </ScrollView>
          </Animated.View>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdropScrim: {
    backgroundColor: 'rgba(0,0,0,0.48)',
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    maxHeight: '88%',
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 16,
  },
  handleHitArea: {
    paddingTop: 10,
    paddingBottom: 14,
    alignItems: 'center',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    opacity: 0.4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  thumb: {
    width: 52,
    height: 44,
    borderRadius: 9,
    backgroundColor: '#121216',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(128,128,128,0.22)',
  },
  thumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerMeta: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  subMeta: {
    fontSize: 12.5,
  },
  closeCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    marginBottom: 10,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '600',
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 44,
    borderRadius: 12,
  },
  quickBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  group: {
    borderRadius: 16,
    paddingHorizontal: 15,
    marginBottom: 12,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    gap: 10,
  },
  controlLabel: {
    fontSize: 14.5,
    fontWeight: '500',
  },
  chevronRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  controlHint: {
    fontSize: 12.5,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 9,
    padding: 2,
  },
  segItem: {
    paddingHorizontal: 11,
    height: 30,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segItemCompact: {
    paddingHorizontal: 8,
    height: 30,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 12,
    fontWeight: '600',
  },
  exitBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exitBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
