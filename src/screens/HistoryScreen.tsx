import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n, type I18nKey, type SupportedLocale } from '../i18n';
import { fileExistsNativePath, importLocalRomFile, removeRomAndStates } from '../services/romService';
import { renameHistoryItem } from '../storage/historyDb';
import { usePalette } from '../theme';
import { SYSTEM_META, type RetroSystem, type RomHistoryItem } from '../types';

interface HistoryScreenProps {
  items: RomHistoryItem[];
  onOpenScanner: (initialUrl?: string) => void;
  onPlayRom: (item: RomHistoryItem, startFresh: boolean) => void;
  onRefresh: () => Promise<void>;
  onRestoreStarterPack?: () => Promise<void>;
}

const POKOBOY_LOGO = require('../../assets/icon.png');
const SYSTEM_ORDER: RetroSystem[] = ['nes', 'gba', 'gbc', 'gb', 'snes', 'md', 'arcade'];

type TranslateFn = (key: I18nKey, params?: Record<string, string | number>) => string;

function formatRelativeTime(ts: number, t: TranslateFn, locale: SupportedLocale): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return t('time.justNow');
  if (diffSec < 3600) return t('time.minutesAgo', { n: Math.floor(diffSec / 60) });
  if (diffSec < 86400) return t('time.hoursAgo', { n: Math.floor(diffSec / 3600) });
  const days = Math.floor(diffSec / 86400);
  if (days === 1) return t('time.yesterday');
  if (days < 7) return t('time.daysAgo', { n: days });
  return new Date(ts).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatPlayDuration(sec: number, t: TranslateFn): string {
  if (sec < 60) return '';
  if (sec < 3600) return t('time.playedMinutes', { n: Math.floor(sec / 60) });
  const h = (sec / 3600).toFixed(1);
  return t('time.playedHours', { n: h });
}

function formatItemDetailMeta(item: RomHistoryItem): string {
  const sys = SYSTEM_META[item.system] ?? SYSTEM_META.nes;
  if (item.system === 'nes') {
    return `${sys.shortLabel} · Mapper ${item.mapper} · ${formatSize(item.romBytes)}`;
  }
  return `${sys.shortLabel} · ${sys.coreName} · ${formatSize(item.romBytes)}`;
}

export function HistoryScreen({
  items,
  onOpenScanner,
  onPlayRom,
  onRefresh,
  onRestoreStarterPack,
}: HistoryScreenProps) {
  const palette = usePalette();
  const { locale, t } = useI18n();
  const [query, setQuery] = useState('');
  const [selectedSystem, setSelectedSystem] = useState<RetroSystem | 'all'>('all');
  const [importing, setImporting] = useState(false);

  const presentSystems = useMemo(() => {
    const set = new Set<RetroSystem>();
    for (const i of items) set.add(i.system || 'nes');
    return SYSTEM_ORDER.filter((s) => set.has(s));
  }, [items]);

  const showSystemFilter = presentSystems.length >= 2;
  const showSearch = items.length > 12;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => {
      if (selectedSystem !== 'all' && i.system !== selectedSystem) return false;
      if (!q) return true;
      return (
        i.title.toLowerCase().includes(q) ||
        i.fileName.toLowerCase().includes(q) ||
        i.system.toLowerCase().includes(q)
      );
    });
  }, [items, query, selectedSystem]);

  const heroItem = !query.trim() && selectedSystem === 'all' && filtered.length > 0 ? filtered[0] : null;
  const listItems = heroItem ? filtered.slice(1) : filtered;

  const handleImportLocal = async () => {
    if (importing) return;
    setImporting(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const item = await importLocalRomFile(asset.uri, asset.name || 'game.nes');
      await onRefresh();
      onPlayRom(item, false);
    } catch (err: any) {
      Alert.alert(
        t('history.importErrorTitle'),
        err?.message || t('history.importErrorFallback')
      );
    } finally {
      setImporting(false);
    }
  };

  const handleItemMenu = (item: RomHistoryItem) => {
    const buttons: {
      text: string;
      style?: 'default' | 'cancel' | 'destructive';
      onPress?: () => void;
    }[] = [
      {
        text: t('history.menuStartFresh'),
        onPress: () => onPlayRom(item, true),
      },
      {
        text: t('history.menuDelete'),
        style: 'destructive',
        onPress: async () => {
          await removeRomAndStates(item);
          await onRefresh();
        },
      },
      { text: t('common.cancel'), style: 'cancel' },
    ];

    if (Platform.OS === 'ios' && typeof Alert.prompt === 'function') {
      buttons.splice(1, 0, {
        text: t('history.menuRename'),
        onPress: () => {
          Alert.prompt(
            t('history.renameTitle'),
            undefined,
            async (text) => {
              if (text && text.trim()) {
                await renameHistoryItem(item.id, text);
                await onRefresh();
              }
            },
            'plain-text',
            item.title
          );
        },
      });
    }

    Alert.alert(item.title, formatItemDetailMeta(item), buttons);
  };

  const renderThumb = (item: RomHistoryItem, width: number, height: number, radius: number) => {
    const hasThumb = item.thumbnailPath && fileExistsNativePath(item.thumbnailPath);
    if (hasThumb) {
      return (
        <Image
          source={{ uri: `file://${item.thumbnailPath}?v=${item.lastPlayedAt}` }}
          style={{
            width,
            height,
            borderRadius: radius,
            backgroundColor: '#121216',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: 'rgba(128, 128, 128, 0.24)',
          }}
          resizeMode="cover"
        />
      );
    }
    return (
      <View
        style={{
          width,
          height,
          borderRadius: radius,
          backgroundColor: '#1B2028',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="game-controller" size={Math.round(height * 0.42)} color="#7A8699" />
      </View>
    );
  };

  const isIOS = Platform.OS === 'ios';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]} edges={['top']}>
      {/* Native Top Bar */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Image source={POKOBOY_LOGO} style={styles.brandIcon} />
          <Text style={[styles.title, { color: palette.text }]} accessibilityRole="header">
            {t('app.brand')}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            onPress={handleImportLocal}
            hitSlop={8}
            accessibilityLabel={t('history.importLocalA11y')}
            style={({ pressed }) => [
              styles.iconBtn,
              {
                backgroundColor: palette.surfaceSecondary,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Ionicons name="folder-open-outline" size={20} color={palette.text} />
          </Pressable>
          {isIOS && items.length > 0 && (
            <Pressable
              onPress={() => onOpenScanner()}
              accessibilityLabel={t('history.scanA11y')}
              testID="scan-qr-button"
              style={({ pressed }) => [
                styles.scanHeaderBtn,
                {
                  backgroundColor: palette.accent,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <Ionicons name="qr-code-outline" size={17} color="#FFFFFF" />
              <Text style={styles.scanHeaderBtnText}>{t('history.scanButton')}</Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Progressive Disclosure: Show compact console filter pills ONLY when >= 2 systems exist */}
      {showSystemFilter && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterStrip}
          style={styles.filterScroll}
        >
          <Pressable
            onPress={() => setSelectedSystem('all')}
            style={[
              styles.filterChip,
              {
                backgroundColor:
                  selectedSystem === 'all' ? palette.accent : palette.surfaceSecondary,
              },
            ]}
          >
            <Text
              style={[
                styles.filterChipText,
                { color: selectedSystem === 'all' ? '#FFFFFF' : palette.textSecondary },
              ]}
            >
              {t('common.all')}
            </Text>
          </Pressable>
          {presentSystems.map((sys) => {
            const active = selectedSystem === sys;
            return (
              <Pressable
                key={sys}
                onPress={() => setSelectedSystem(sys)}
                style={[
                  styles.filterChip,
                  { backgroundColor: active ? palette.accent : palette.surfaceSecondary },
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: active ? '#FFFFFF' : palette.textSecondary },
                  ]}
                >
                  {SYSTEM_META[sys].shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {showSearch && (
        <View style={styles.searchWrap}>
          <View style={[styles.searchBox, { backgroundColor: palette.surfaceSecondary }]}>
            <Ionicons name="search" size={17} color={palette.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('history.searchPlaceholder')}
              placeholderTextColor={palette.textMuted}
              style={[styles.searchInput, { color: palette.text }]}
              clearButtonMode="while-editing"
            />
          </View>
        </View>
      )}

      {items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyGlyph, { backgroundColor: palette.surfaceSecondary }]}>
            <Ionicons name="game-controller-outline" size={44} color={palette.accent} />
          </View>
          <Text style={[styles.emptyTitle, { color: palette.text }]}>{t('history.emptyTitle')}</Text>
          <Text style={[styles.emptyDesc, { color: palette.textSecondary }]}>
            {t('history.emptyDesc')}
          </Text>
          <Pressable
            onPress={() => onOpenScanner()}
            testID="empty-scan-button"
            style={({ pressed }) => [
              styles.primaryCta,
              { backgroundColor: palette.accent, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Ionicons name="qr-code-outline" size={20} color="#FFFFFF" />
            <Text style={styles.primaryCtaText}>{t('history.emptyPrimaryCta')}</Text>
          </Pressable>
          <Pressable
            onPress={handleImportLocal}
            style={({ pressed }) => [styles.secondaryLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Text style={[styles.secondaryLinkText, { color: palette.textSecondary }]}>
              {t('history.emptyImportLink')}
            </Text>
          </Pressable>
          {onRestoreStarterPack && (
            <Pressable
              onPress={onRestoreStarterPack}
              style={({ pressed }) => [styles.secondaryLink, { marginTop: 4, opacity: pressed ? 0.65 : 1 }]}
            >
              <Text style={[styles.secondaryLinkText, { color: palette.accent }]}>
                {t('history.emptyRestoreStarter')}
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        <FlatList
          data={listItems}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.listContent,
            !isIOS ? { paddingBottom: 108 } : { paddingBottom: 36 },
          ]}
          ListHeaderComponent={
            <>
              {heroItem && (
                <View style={styles.sectionBlock}>
                  <Text style={[styles.sectionHeading, { color: palette.textSecondary }]}>
                    {t('history.sectionResume')}
                  </Text>
                  <Pressable
                    onPress={() => onPlayRom(heroItem, false)}
                    onLongPress={() => handleItemMenu(heroItem)}
                    testID="hero-resume-card"
                    style={({ pressed }) => [
                      styles.heroCard,
                      { backgroundColor: palette.heroBg, opacity: pressed ? 0.92 : 1 },
                    ]}
                  >
                    {renderThumb(heroItem, 128, 108, 10)}
                    <View style={styles.heroInfo}>
                      <View style={styles.heroTitleRow}>
                        <View style={styles.heroSysChip}>
                          <Text style={styles.heroSysChipText}>
                            {(SYSTEM_META[heroItem.system] ?? SYSTEM_META.nes).shortLabel}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.heroTitle} numberOfLines={2}>
                        {heroItem.title}
                      </Text>
                      <Text style={styles.heroMeta} numberOfLines={1}>
                        {formatRelativeTime(heroItem.lastPlayedAt, t, locale)}
                        {formatPlayDuration(heroItem.totalPlaySec, t)}
                      </Text>
                      <View style={[styles.heroPlayBadge, { backgroundColor: palette.accent }]}>
                        <Ionicons name="play" size={13} color="#FFFFFF" />
                        <Text style={styles.heroPlayBadgeText}>{t('history.playNow')}</Text>
                      </View>
                    </View>
                  </Pressable>
                </View>
              )}

              {listItems.length > 0 && (
                <Text
                  style={[
                    styles.sectionHeading,
                    { color: palette.textSecondary, marginTop: heroItem ? 24 : 8, marginBottom: 8 },
                  ]}
                >
                  {selectedSystem === 'all'
                    ? t('history.sectionAll', { n: items.length })
                    : t('history.sectionSystem', {
                        system: SYSTEM_META[selectedSystem].label,
                        n: filtered.length,
                      })}
                </Text>
              )}
            </>
          }
          renderItem={({ item, index }) => {
            const isFirst = index === 0;
            const isLast = index === listItems.length - 1;
            const sysMeta = SYSTEM_META[item.system] ?? SYSTEM_META.nes;
            return (
              <Pressable
                onPress={() => onPlayRom(item, false)}
                onLongPress={() => handleItemMenu(item)}
                style={({ pressed }) => [
                  styles.row,
                  {
                    backgroundColor: palette.surface,
                    borderTopLeftRadius: isFirst ? 14 : 0,
                    borderTopRightRadius: isFirst ? 14 : 0,
                    borderBottomLeftRadius: isLast ? 14 : 0,
                    borderBottomRightRadius: isLast ? 14 : 0,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                {renderThumb(item, 60, 52, 8)}
                <View style={styles.rowText}>
                  <View style={styles.rowTitleLine}>
                    <View
                      style={[
                        styles.rowSysChip,
                        { backgroundColor: palette.surfaceSecondary },
                      ]}
                    >
                      <Text style={[styles.rowSysChipText, { color: palette.textSecondary }]}>
                        {sysMeta.shortLabel}
                      </Text>
                    </View>
                    <Text style={[styles.rowTitle, { color: palette.text }]} numberOfLines={1}>
                      {item.title}
                    </Text>
                  </View>
                  <Text style={[styles.rowMeta, { color: palette.textMuted }]} numberOfLines={1}>
                    {formatRelativeTime(item.lastPlayedAt, t, locale)} · {formatSize(item.romBytes)}
                    {item.system === 'nes' ? ` · Mapper ${item.mapper}` : ` · ${sysMeta.coreName}`}
                  </Text>
                </View>
                <Pressable
                  onPress={() => handleItemMenu(item)}
                  hitSlop={10}
                  accessibilityLabel={t('history.moreA11y', { title: item.title })}
                  style={styles.moreBtn}
                >
                  <Ionicons name="ellipsis-horizontal" size={18} color={palette.textMuted} />
                </Pressable>
                {!isLast && (
                  <View style={[styles.rowDivider, { backgroundColor: palette.separator }]} />
                )}
              </Pressable>
            );
          }}
        />
      )}

      {/* Android Material 3 Single Extended FAB */}
      {!isIOS && (
        <Pressable
          onPress={() => onOpenScanner()}
          testID="android-scan-fab"
          style={({ pressed }) => [
            styles.androidFab,
            { backgroundColor: palette.accent, opacity: pressed ? 0.88 : 1 },
          ]}
        >
          <Ionicons name="qr-code-outline" size={20} color="#FFFFFF" />
          <Text style={styles.androidFabText}>{t('history.scanButton')}</Text>
        </Pressable>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 10,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandIcon: {
    width: 34,
    height: 34,
    borderRadius: 9,
  },
  title: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  scanHeaderBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  filterScroll: {
    flexGrow: 0,
    marginBottom: 8,
  },
  filterStrip: {
    paddingHorizontal: 20,
    gap: 8,
    alignItems: 'center',
  },
  filterChip: {
    height: 30,
    paddingHorizontal: 13,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  searchWrap: {
    paddingHorizontal: 20,
    marginBottom: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 4,
  },
  sectionBlock: {
    marginTop: 4,
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    marginLeft: 2,
  },
  heroCard: {
    flexDirection: 'row',
    padding: 14,
    borderRadius: 16,
    gap: 14,
    alignItems: 'center',
  },
  heroInfo: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 4,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroSysChip: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  heroSysChipText: {
    color: '#D4D6DF',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  heroTitle: {
    color: '#F5F5F7',
    fontSize: 17,
    fontWeight: '700',
  },
  heroMeta: {
    color: '#B6B6C2',
    fontSize: 13,
  },
  heroPlayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 10,
  },
  heroPlayBadgeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 72,
    gap: 12,
    position: 'relative',
  },
  rowText: {
    flex: 1,
    gap: 5,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  rowSysChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  rowSysChipText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  rowTitle: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '600',
  },
  rowMeta: {
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  moreBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowDivider: {
    position: 'absolute',
    left: 86,
    right: 14,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    paddingBottom: 72,
  },
  emptyGlyph: {
    width: 88,
    height: 88,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 10,
    textAlign: 'center',
  },
  emptyDesc: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 28,
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 52,
    paddingHorizontal: 28,
    borderRadius: 14,
  },
  primaryCtaText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryLink: {
    marginTop: 18,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  secondaryLinkText: {
    fontSize: 14,
    fontWeight: '500',
  },
  androidFab: {
    position: 'absolute',
    right: 20,
    bottom: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 56,
    paddingHorizontal: 20,
    borderRadius: 16,
    elevation: 5,
  },
  androidFabText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
});
