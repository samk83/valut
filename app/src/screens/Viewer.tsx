import Ionicons from '@expo/vector-icons/Ionicons';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ComponentProps, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import VaultCore, { VaultItem } from '../../modules/vault-core';
import { C, F } from '../theme';
import { month, spacing, t } from '../i18n';
import { matchingLines, SearchNote, terms } from '../search';
import { getNote, noteFor, useSearchProgress } from '../searchIndex';
import { Busy, Button, s } from '../ui';
import { PhotoPage } from './PhotoPage';

const dayLabel = (ms: number) => {
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const parts = { month: month(d.getMonth()), day: d.getDate(), year: d.getFullYear() };
  return sameYear ? t('date.day', parts) : t('date.dayYear', parts);
};

const fullDate = (ms: number) => {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return t('date.full', { month: month(d.getMonth()), day: d.getDate(), year: d.getFullYear(), time: `${hh}:${mm}` });
};

const sizeLabel = (bytes: number) => {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const typeLabel = (item: VaultItem) => {
  const sub = item.mimeType?.split('/')[1]?.toUpperCase();
  const kind = item.kind === 'VIDEO' ? t('common.video') : t('common.photo');
  return sub ? `${kind} · ${sub}` : kind;
};

const clock = (sec: number) => {
  const t = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

type IconName = ComponentProps<typeof Ionicons>['name'];

function RoundButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [vs.round, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={20} color={C.ivory} />
    </Pressable>
  );
}

function ToolButton({ icon, label, color = '#D9D4CA', onPress, active }: { icon: IconName; label: string; color?: string; onPress: () => void; active?: boolean }) {
  const c = active ? C.brass : color;
  return (
    <Pressable accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [vs.tool, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={22} color={c} />
      <Text style={[vs.toolText, { color: c }]}>{label}</Text>
    </Pressable>
  );
}

const blocked = () => t('viewer.blocked');

/** Bottom sheet in place of a system alert. Deletion goes only through VaultCore.delete. */
function DestroySheet({ item, visible, onCancel, onDone }: { item: VaultItem; visible: boolean; onCancel: () => void; onDone: () => void }) {
  const [working, setWorking] = useState(false);
  const inFlight = useRef(false);
  const destroy = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(true);
    try {
      await VaultCore.delete(item.id);
      onDone();
    } catch {
      setWorking(false);
      Alert.alert(t('viewer.notDestroyed'), t('viewer.notDestroyedBody'));
    } finally {
      inFlight.current = false;
    }
  };
  const size = sizeLabel(item.size);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => {
        if (!working) onCancel();
      }} statusBarTranslucent>
      <Pressable style={vs.scrim} onPress={() => !working && onCancel()} accessibilityLabel={t('viewer.keep')} />
      <View style={vs.sheet}>
        <View style={vs.grabber} />
        <Text style={[s.label, { color: C.danger, letterSpacing: spacing(3), marginTop: 6 }]}>{t('viewer.permanent')}</Text>
        <Text style={vs.sheetTitle}>{t('viewer.destroyOne')}</Text>
        <Text style={[s.body, { fontSize: 14, color: C.muted, lineHeight: 23 }]}>
          {t('viewer.destroyBody')}
        </Text>
        <View style={vs.meta}>
          <Text style={[s.small, { color: '#D9D4CA' }]}>{typeLabel(item)}</Text>
          {!!size && <Text style={[s.small, { color: C.faint, marginLeft: 'auto' }]}>{size}</Text>}
        </View>
        {working ? (
          <View style={{ height: 56 + 12 + 48, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={C.danger} />
          </View>
        ) : (
          <>
            <Button label={t('viewer.destroy')} kind="danger" onPress={destroy} style={{ marginTop: 6 }} />
            <Button label={t('viewer.keep')} kind="ghost" onPress={onCancel} style={{ height: 48 }} />
          </>
        )}
      </View>
    </Modal>
  );
}

/**
 * Decrypted in memory only; there is no share or save button (SPEC AC-40). Swiping goes through
 * [list], what the user opened the photo from: the gallery, one album, or search results.
 */
export function PhotoViewer({
  item: first,
  list,
  highlight,
  onClose,
  onDeleted,
}: {
  item: VaultItem;
  list: VaultItem[];
  highlight?: string;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [photos] = useState(() => {
    const p = list.filter((i) => i.kind === 'PHOTO');
    return p.some((i) => i.id === first.id) ? p : [first];
  });
  const [index, setIndex] = useState(() => photos.findIndex((p) => p.id === first.id));
  const item = photos[index] ?? first;
  const pager = useRef<FlatList<VaultItem>>(null);
  const [rotation, setRotation] = useState(0);
  const [info, setInfo] = useState(false);
  // The photo on screen when Destroy was tapped: a swipe still settling must not change it.
  const [doomed, setDoomed] = useState<VaultItem | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  // Text in the photo, read on this phone (photo search). Opened from a search: shown at once.
  const [showText, setShowText] = useState(!!highlight?.trim() && VaultCore.canRead);
  const [fetched, setFetched] = useState<{ id: string; note: SearchNote | null } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Re-render when background reading finishes this photo's note.
  useSearchProgress();
  const mine = fetched?.id === item.id ? fetched : null;
  const note = getNote(item.id) ?? mine?.note ?? null;
  const reading = showText && !note && VaultCore.canRead ? (mine ? 'failed' : 'reading') : 'idle';
  const copied = copiedId === item.id;

  useEffect(() => {
    if (!showText || getNote(item.id) || !VaultCore.canRead) return;
    let live = true;
    noteFor(item.id)
      .then((n) => live && setFetched({ id: item.id, note: n }))
      .catch(() => live && setFetched({ id: item.id, note: null }));
    return () => {
      live = false;
    };
  }, [showText, item]);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  // The search words' lines are marked strongly, the other lines lightly.
  const marked = new Set(note && highlight ? terms(highlight).flatMap((w) => matchingLines(note, w)) : []);
  const show = (i: number) => {
    if (i === index || !photos[i]) return;
    setIndex(i);
    setRotation(0);
  };
  const go = (step: number) => {
    if (!photos[index + step]) return;
    pager.current?.scrollToIndex({ index: index + step, animated: true });
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={vs.top}>
        <RoundButton icon="chevron-back" label={t('common.back')} onPress={onClose} />
        <View style={{ alignItems: 'center', gap: 2, flex: 1 }}>
          <Text style={vs.date}>{dayLabel(item.createdAt)}</Text>
          <Text style={vs.count}>{t('viewer.position', { index: index + 1, total: photos.length })}</Text>
        </View>
        <View style={{ width: 44 }} />
      </View>

      <View style={{ flex: 1, overflow: 'hidden' }} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {box.w > 0 && (
          <FlatList
            ref={pager}
            // A new width (iPad turned or resized) lays the pages out again at the same photo.
            key={box.w}
            data={photos}
            extraData={[index, rotation, box, showText, note]}
            keyExtractor={(p) => p.id}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={index}
            getItemLayout={(_, i) => ({ length: box.w, offset: box.w * i, index: i })}
            initialNumToRender={1}
            maxToRenderPerBatch={1}
            // The photo on screen and one on each side: each holds a decrypted photo in memory.
            windowSize={3}
            scrollEventThrottle={16}
            onScroll={(e) => show(Math.round(e.nativeEvent.contentOffset.x / box.w))}
            renderItem={({ item: p, index: i }) => (
              <PhotoPage item={p} box={box} active={i === index} rotation={i === index ? rotation : 0} note={i === index && showText ? note : null} marked={marked} />
            )}
          />
        )}
        {index > 0 && (
          <Pressable accessibilityLabel={t('viewer.previous')} onPress={() => go(-1)} style={[vs.arrow, { left: 8 }]}>
            <Ionicons name="chevron-back" size={22} color={C.ivory} />
          </Pressable>
        )}
        {index < photos.length - 1 && (
          <Pressable accessibilityLabel={t('viewer.next')} onPress={() => go(1)} style={[vs.arrow, { right: 8 }]}>
            <Ionicons name="chevron-forward" size={22} color={C.ivory} />
          </Pressable>
        )}
      </View>

      {info && (
        <View style={vs.info}>
          {[
            [t('viewer.date'), fullDate(item.createdAt)],
            [t('viewer.size'), sizeLabel(item.size) || '—'],
            [t('viewer.type'), typeLabel(item)],
          ].map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
              <Text style={[s.small, { color: C.faint }]}>{k}</Text>
              <Text style={[s.small, { color: C.ivory }]}>{v}</Text>
            </View>
          ))}
        </View>
      )}

      {showText && (
        <View style={vs.textPanel}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, fontFamily: F.bold, fontSize: 14, color: C.ivory }}>{t('viewer.textTitle')}</Text>
            {!!note?.text && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  VaultCore.copyText(note.text);
                  setCopiedId(item.id);
                  clearTimeout(copyTimer.current);
                  copyTimer.current = setTimeout(() => setCopiedId(null), 4000);
                }}
                style={({ pressed }) => [vs.copy, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={15} color={C.brass} />
                <Text style={{ fontFamily: F.medium, fontSize: 13, color: C.ivory }}>{copied ? t('viewer.copied') : t('viewer.copyAll')}</Text>
              </Pressable>
            )}
          </View>
          {copied && <Text style={[s.small, { fontSize: 12 }]}>{t('viewer.copiedBody')}</Text>}
          {reading === 'reading' && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator color={C.brass} size="small" />
              <Text style={s.small}>{t('viewer.reading')}</Text>
            </View>
          )}
          {reading === 'failed' && <Text style={s.small}>{t('viewer.readFailed')}</Text>}
          {note && !note.text.trim() && <Text style={s.small}>{t('viewer.noText')}</Text>}
          {!!note?.text.trim() && (
            <ScrollView style={{ maxHeight: 150 }}>
              <Text selectable style={{ fontFamily: F.body, fontSize: 14, lineHeight: 21, color: C.muted }}>
                {note.text}
              </Text>
            </ScrollView>
          )}
        </View>
      )}

      <View style={vs.toolbar}>
        <ToolButton icon="sync-outline" label={t('viewer.rotate')} onPress={() => setRotation((r) => (r + 90) % 360)} />
        {VaultCore.canRead && <ToolButton icon="text-outline" label={t('viewer.text')} active={showText} onPress={() => setShowText((v) => !v)} />}
        <ToolButton icon="information-circle-outline" label={t('viewer.info')} active={info} onPress={() => setInfo((v) => !v)} />
        <ToolButton icon="trash-outline" label={t('viewer.destroy')} color={C.danger} onPress={() => setDoomed(item)} />
      </View>
      <DestroySheet item={doomed ?? item} visible={!!doomed} onCancel={() => setDoomed(null)} onDone={() => doomed && onDeleted(doomed.id)} />
    </View>
  );
}

/**
 * iPhone/iPad: the player reads the encrypted video through the vault, part by part, and nothing
 * is written in the clear (ios/VideoStreaming.swift). Android still plays from a private
 * decrypted file, removed on close and on lock, so the "nothing cached" label is not shown there.
 */
export function VideoPlayer({ item, onClose, onDeleted }: { item: VaultItem; onClose: () => void; onDeleted: (id: string) => void }) {
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [time, setTime] = useState({ now: 0, total: 0, playing: false, muted: false });
  const [barWidth, setBarWidth] = useState(0);
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
  });
  useEffect(() => {
    let live = true;
    VaultCore.openVideo(item.id)
      // Left before it opened: close it now, or its key would stay in memory until the lock.
      .then((u) => (live ? setUri(u) : VaultCore.closeVideoAt(u)))
      .catch(() => live && setError(true));
    return () => {
      live = false;
      VaultCore.closeVideo();
    };
  }, [item]);
  useEffect(() => {
    if (uri) player.play();
  }, [uri, player]);
  useEffect(() => {
    const t = setInterval(() => {
      try {
        // A damaged video, or one the lock closed: say so instead of a black screen.
        if (player.status === 'error') setError(true);
        setTime({ now: player.currentTime, total: player.duration, playing: player.playing, muted: player.muted });
      } catch {}
    }, 250);
    return () => clearInterval(t);
  }, [player]);

  const progress = time.total > 0 ? Math.min(1, time.now / time.total) : 0;
  const toggle = () => {
    if (player.playing) player.pause();
    else {
      if (time.total > 0 && time.now >= time.total - 0.25) player.currentTime = 0;
      player.play();
    }
  };
  const askDestroy = () => {
    try {
      player.pause();
    } catch {}
    setConfirm(true);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={vs.top}>
        <RoundButton icon="chevron-back" label={t('common.back')} onPress={onClose} />
        {Platform.OS === 'ios' && (
          <View style={vs.streamPill}>
            <Text style={[s.small, { fontSize: 11, lineHeight: 15, color: C.muted, textAlign: 'center' }]} numberOfLines={2}>{t('viewer.streaming')}</Text>
          </View>
        )}
        <View style={{ width: 44 }} />
      </View>

      <Pressable style={{ flex: 1, justifyContent: 'center' }} onPress={uri ? toggle : undefined} accessibilityLabel={time.playing ? t('viewer.pause') : t('viewer.play')}>
        {uri && !error && <VideoView player={player} style={{ flex: 1 }} nativeControls={false} contentFit="contain" />}
        {error && <Text style={[s.body, { margin: 24, color: C.danger, textAlign: 'center' }]}>{blocked()}</Text>}
      </Pressable>

      <View style={{ paddingHorizontal: 22, gap: 10, paddingTop: 12 }}>
        <Pressable
          accessibilityLabel={t('viewer.seek')}
          onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            if (barWidth > 0 && time.total > 0) player.currentTime = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWidth)) * time.total;
          }}
          style={{ height: 24, justifyContent: 'center' }}
        >
          <View style={vs.track}>
            <View style={[vs.fill, { width: `${progress * 100}%` }]} />
          </View>
          <View style={[vs.knob, { left: progress * barWidth - 8 }]} />
        </Pressable>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={vs.time}>{clock(time.now)}</Text>
          <Text style={vs.time}>{clock(time.total)}</Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 40, paddingTop: 18, paddingBottom: 10 }}>
        <Pressable accessibilityLabel={t('viewer.back10')} onPress={() => player.seekBy(-10)} style={vs.skip}>
          <Text style={vs.skipText}>−10</Text>
        </Pressable>
        <Pressable accessibilityLabel={time.playing ? t('viewer.pause') : t('viewer.play')} onPress={toggle} style={({ pressed }) => [vs.play, pressed && { opacity: 0.8 }]}>
          <Ionicons name={time.playing ? 'pause' : 'play'} size={26} color={C.bg} style={time.playing ? undefined : { marginLeft: 3 }} />
        </Pressable>
        <Pressable accessibilityLabel={t('viewer.forward10')} onPress={() => player.seekBy(10)} style={vs.skip}>
          <Text style={vs.skipText}>+10</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, paddingTop: 6, paddingBottom: 36 }}>
        <Pressable
          accessibilityLabel={time.muted ? t('viewer.unmute') : t('viewer.mute')}
          onPress={() => (player.muted = !player.muted)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 6 }}
        >
          <Ionicons name={time.muted ? 'volume-mute-outline' : 'volume-medium-outline'} size={20} color={C.muted} />
          <Text style={[s.small, { fontSize: 12 }]}>{time.muted ? t('viewer.muted') : t('viewer.soundOn')}</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityLabel={t('viewer.destroyVideo')} onPress={askDestroy} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 6 }}>
          <Ionicons name="trash-outline" size={20} color={C.danger} />
          <Text style={[s.small, { fontSize: 12, color: C.danger }]}>{t('viewer.destroy')}</Text>
        </Pressable>
      </View>
      {!uri && !error && <Busy label={t('viewer.decrypting')} />}
      <DestroySheet item={item} visible={confirm} onCancel={() => setConfirm(false)} onDone={() => onDeleted(item.id)} />
    </View>
  );
}

const vs = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 52, paddingHorizontal: 14, paddingBottom: 10 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(28,33,44,0.7)', alignItems: 'center', justifyContent: 'center' },
  date: { fontFamily: F.title, fontSize: 16, color: C.ivory },
  count: { fontFamily: F.body, fontSize: 11, color: C.faint },
  arrow: { position: 'absolute', top: '50%', marginTop: -22, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(28,33,44,0.55)', alignItems: 'center', justifyContent: 'center' },
  textPanel: { marginHorizontal: 16, marginTop: 10, padding: 14, gap: 10, borderRadius: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: C.outline },
  info: { marginHorizontal: 16, marginTop: 10, padding: 14, borderRadius: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  toolbar: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 10, paddingHorizontal: 12, paddingBottom: 34 },
  tool: { minWidth: 72, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 6 },
  toolText: { fontFamily: F.medium, fontSize: 11 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    paddingTop: 14,
    paddingHorizontal: 24,
    paddingBottom: 36,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: '#161A23',
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 14,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#3A3F4A' },
  sheetTitle: { fontFamily: F.title, fontSize: 30, lineHeight: 36, color: C.ivory },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: '#0E1117', borderWidth: 1, borderColor: C.line },
  streamPill: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: '#2A2F3A', flexShrink: 1, marginHorizontal: 8 },
  track: { height: 4, borderRadius: 2, backgroundColor: '#2A2F3A', overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: C.brass },
  knob: { position: 'absolute', top: 4, width: 16, height: 16, borderRadius: 8, backgroundColor: C.brass },
  time: { fontFamily: F.body, fontSize: 12, color: C.muted, fontVariant: ['tabular-nums'] },
  skip: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  skipText: { fontFamily: F.medium, fontSize: 14, color: C.ivory },
  play: { width: 72, height: 72, borderRadius: 36, backgroundColor: C.brass, alignItems: 'center', justifyContent: 'center' },
});
