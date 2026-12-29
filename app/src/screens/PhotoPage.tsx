import { ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import VaultCore, { VaultItem } from '../../modules/vault-core';
import { t } from '../i18n';
import { SearchNote } from '../search';
import { C } from '../theme';
import { s } from '../ui';

const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.5;
const DOUBLE_TAP_MS = 300;
// Once zoomed, the picture is decoded for a frame this many times larger, so it stays sharp.
const SHARP = 3;

type Size = { w: number; h: number };

/** The lines found in the photo, drawn over it. [marked] lines hold the search words. */
function TextBoxes({ note, marked, box }: { note: SearchNote; marked: Set<number>; box: Size }) {
  // Where the photo sits inside the box (resizeMode contain).
  const scale = Math.min(box.w / note.w, box.h / note.h);
  const w = note.w * scale;
  const h = note.h * scale;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: (box.w - w) / 2, top: (box.h - h) / 2, width: w, height: h }}>
      {note.lines.map((l, i) => {
        const strong = marked.has(i);
        return (
          <View
            key={i}
            style={{
              position: 'absolute',
              left: `${l.b[0] * 100}%`,
              top: `${l.b[1] * 100}%`,
              width: `${l.b[2] * 100}%`,
              height: `${l.b[3] * 100}%`,
              borderRadius: 3,
              borderWidth: strong ? 2 : 1,
              borderColor: strong ? '#E8B44A' : 'rgba(242,238,230,0.35)',
              backgroundColor: strong ? 'rgba(232,180,74,0.25)' : 'transparent',
            }}
          />
        );
      })}
    </View>
  );
}

/**
 * One photo of the viewer. Decrypted in memory while the page is on or next to the screen.
 * iPhone/iPad: pinch or double tap to zoom; the system's own scroll view does it, so panning
 * and swiping on to the next photo at the edge feel as everywhere else.
 */
export function PhotoPage({
  item,
  box,
  active,
  rotation,
  note,
  marked,
}: {
  item: VaultItem;
  box: Size;
  /** The page on screen; the ones beside it are only prepared. */
  active: boolean;
  rotation: number;
  /** Text boxes to draw, or null. */
  note: SearchNote | null;
  marked: Set<number>;
}) {
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [sharp, setSharp] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const zoom = useRef(1);
  const lastTap = useRef(0);

  useEffect(() => {
    let live = true;
    VaultCore.photoUri(item)
      .then((u) => live && setUri(u))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [item]);

  const zoomTo = (x: number, y: number, width: number, height: number, animated: boolean) => scroll.current?.scrollResponderZoomTo({ x, y, width, height, animated });

  // Swiped away: the photo is whole again when the user comes back.
  useEffect(() => {
    if (active || Platform.OS !== 'ios' || zoom.current <= 1) return;
    zoomTo(0, 0, box.w, box.h, false);
    zoom.current = 1;
  }, [active, box]);

  const sideways = rotation % 180 !== 0;
  const k = sharp && active ? SHARP : 1;
  const w = (sideways ? box.h : box.w) * k;
  const h = (sideways ? box.w : box.h) * k;
  // Touches go to the page itself, so a double tap knows where it landed.
  const content = (
    <View pointerEvents="none" style={{ width: box.w, height: box.h, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {uri && (
        // Centred by hand: a frame larger than the page would otherwise be pushed to one side.
        <Image
          source={{ uri }}
          resizeMode="contain"
          style={{ position: 'absolute', left: (box.w - w) / 2, top: (box.h - h) / 2, width: w, height: h, transform: [{ rotate: `${rotation}deg` }, { scale: 1 / k }] }}
        />
      )}
      {uri && note && note.w > 0 && note.h > 0 && rotation === 0 && <TextBoxes note={note} marked={marked} box={box} />}
      {error && <Text style={[s.body, { margin: 24, color: C.danger, textAlign: 'center' }]}>{t('viewer.blocked')}</Text>}
      {!uri && !error && <ActivityIndicator color={C.brass} size="large" />}
    </View>
  );
  if (Platform.OS !== 'ios') return content;
  return (
    <ScrollView
      ref={scroll}
      style={{ width: box.w, height: box.h }}
      contentContainerStyle={{ width: box.w, height: box.h }}
      minimumZoomScale={1}
      maximumZoomScale={uri ? MAX_ZOOM : 1}
      bouncesZoom
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(e) => {
        const z = e.nativeEvent.zoomScale ?? 1;
        zoom.current = z;
        if (z > 1.05 && !sharp) setSharp(true);
      }}
    >
      <Pressable
        accessible={false}
        onPress={(e) => {
          const now = Date.now();
          const twice = now - lastTap.current < DOUBLE_TAP_MS;
          lastTap.current = twice ? 0 : now;
          if (!twice || !uri) return;
          if (zoom.current > 1.05) return zoomTo(0, 0, box.w, box.h, true);
          const { locationX: x, locationY: y } = e.nativeEvent;
          const zw = box.w / DOUBLE_TAP_ZOOM;
          const zh = box.h / DOUBLE_TAP_ZOOM;
          zoomTo(x - zw / 2, y - zh / 2, zw, zh, true);
        }}
      >
        {content}
      </Pressable>
    </ScrollView>
  );
}
