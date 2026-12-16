import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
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
  const hasThumb = item.thumbnailPath && fileExistsNativePath(item.thumbnailPath);
  const sysMeta = SYSTEM_META[item.system] ?? SYSTEM_META.nes;
  const isTwoButtonActive =
    preferences.gamepadLayout === 'two' ||
    (preferences.gamepadLayout === 'auto' && sysMeta.supportsTurbo);
  const subMetaText =
    item.system === 'nes'
      ? t('pause.subMetaNes', { mapper: item.mapper })
      : t('pause.subMetaGeneric', { system: sysMeta.shortLabel, core: sysMeta.coreName });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={onResume}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onResume} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.bg,
              borderColor: palette.separator,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: palette.textMuted }]} />
          <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
            {/* Cartridge Header with Live Pixel Thumbnail */}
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
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 34,
    maxHeight: '88%',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    opacity: 0.4,
    alignSelf: 'center',
    marginBottom: 14,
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
