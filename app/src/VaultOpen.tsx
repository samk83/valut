import { memo, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, useWindowDimensions, View } from 'react-native';

import { C } from './theme';

/**
 * Gold ring-puzzle vault that opens over the freshly unlocked app (owner design, 2026-12-29):
 * three rings turn one after another until each gem clicks into the notch under the pointer,
 * a light runs up the lined-up gems, the key turns, the bolts pull in and the door swings open.
 *
 * The art is pre-drawn layers (assets/vault, drawn from the approved mockup); only opacity and
 * transforms animate, all on the native driver. The home screen is already there underneath,
 * so nothing waits for the animation. Taps are held until the door is open (a timer ends it
 * even if the animation stalls). With Reduce Motion on, App does not show it at all.
 */
export const VAULT_OPEN_MS = 1220;

const IMG = {
  aura: require('../assets/vault/aura.png'),
  plate: require('../assets/vault/plate.png'),
  bolts: require('../assets/vault/bolts.png'),
  face: require('../assets/vault/face.png'),
  ring0: require('../assets/vault/ring0.png'),
  ring1: require('../assets/vault/ring1.png'),
  ring2: require('../assets/vault/ring2.png'),
  top: require('../assets/vault/top.png'),
  key: require('../assets/vault/key.png'),
  glow: require('../assets/vault/glow.png'),
};
const RING_IMG = [IMG.ring0, IMG.ring1, IMG.ring2];

// Known ahead of time, so with Reduce Motion on the closed vault never flashes for a frame.
let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled()
  .then((on) => (reduceMotion = on))
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => (reduceMotion = on));

/** False when the phone's Reduce Motion setting is on: then the vault simply opens. */
export const vaultOpenWanted = () => !reduceMotion;

// Timeline in seconds (as in the mockup), turned into 0..1 progress.
const T = VAULT_OPEN_MS / 1000;
const at = (s: number) => s / T;
const RINGS = [
  { radius: 146, from: 235, start: 0, end: 0.36 },
  { radius: 112, from: -190, start: 0.06, end: 0.48 },
  { radius: 78, from: 290, start: 0.12, end: 0.6 },
];
const ALIGNED = 0.62; // all three gems in line
const SPARKS = Array.from({ length: 34 }, (_, i) => ({ angle: (i / 34) * Math.PI * 2 + (i % 3) * 0.2, speed: 150 + ((i * 37) % 90), spin: i * 29 }));
// Ease out with a tiny settle, so each ring stops cleanly in its notch.
const settle = (x: number) => (x < 0.85 ? (1 - Math.pow(1 - x / 0.85, 3)) * 1.012 : 1.012 - 0.012 * (1 - Math.pow(1 - (x - 0.85) / 0.15, 3)));
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const linear = (x: number) => x;
const SAMPLES = 10;

/**
 * Holds `from` until second a, moves to `to` by second b along `curve`, then holds.
 * The curve is baked into the ranges: the native driver on iOS and Android ignores an
 * interpolation's easing, and a zero-width segment at 0 (a == 0) gives NaN on iOS, so it
 * is never emitted.
 */
function track(p: Animated.Value, a: number, b: number, from: number, to: number, curve: (x: number) => number, unit = '') {
  const n = curve === linear ? 1 : SAMPLES;
  const inputRange: number[] = [];
  const values: number[] = [];
  if (at(a) > 0) {
    inputRange.push(0);
    values.push(from);
  }
  for (let k = 0; k <= n; k++) {
    inputRange.push(at(a + ((b - a) * k) / n));
    values.push(from + (to - from) * curve(k / n));
  }
  if (at(b) < 1) {
    inputRange.push(1);
    values.push(to);
  }
  const outputRange = unit ? values.map((v) => `${v}${unit}`) : values;
  return p.interpolate({ inputRange, outputRange: outputRange as number[], extrapolate: 'clamp' });
}

/** 0 until second a, `max` at peak, back to 0 by second b (all after 0). */
const blink = (p: Animated.Value, a: number, peak: number, b: number, max: number) =>
  p.interpolate({ inputRange: [0, at(a), at(peak), at(b), 1], outputRange: [0, 0, max, 0, 0], extrapolate: 'clamp' });

/**
 * Keeps the vault art decoded at full size while the PIN screen is up (off screen, invisible),
 * so the first frame of the vault is ready the moment the PIN is right.
 */
export function VaultPreload() {
  const { width, height } = useWindowDimensions();
  const size = vaultSize(width, height);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -2 * size - 100, top: 0, width: size, height: size, opacity: 0 }}>
      {Object.values(IMG).map((src, i) => (
        <Image key={i} source={src} style={{ position: 'absolute', width: size, height: size }} />
      ))}
    </View>
  );
}

/** The art is drawn on a 400-unit square (the vault itself is 384 units across). */
const vaultSize = (width: number, height: number) => Math.min(width * (400 / 390), height * 0.55, 560);

function build(p: Animated.Value, width: number, height: number) {
  const size = vaultSize(width, height);
  const u = size / 400;
  const end = ALIGNED + 0.55;
  return {
    size,
    u,
    doorTurn: track(p, 0.82, 1.22, 0, -105, inOut, 'deg'),
    doorFade: track(p, 1.08, 1.22, 1, 0, linear),
    shade: track(p, 0.84, 1.22, 1, 0, inOut),
    bolts: track(p, 0.74, 0.84, 1, 0.87, inOut),
    key: track(p, 0.64, 0.76, 0, 90, inOut, 'deg'),
    beam: p.interpolate({ inputRange: [0, at(ALIGNED), at(0.7), at(0.8), at(0.95), 1], outputRange: [0, 0, 0.9, 0.9, 0, 0], extrapolate: 'clamp' }),
    glow: blink(p, ALIGNED, 0.7, 0.95, 0.85),
    rings: RINGS.map((r) => ({
      turn: track(p, r.start, r.end, r.from, 0, settle, 'deg'),
      pulse: blink(p, r.end, r.end + 0.02, r.end + 0.12, 0.9),
      pulseGrow: track(p, r.end, r.end + 0.12, 1, 1.05, linear),
      lit: track(p, r.end, r.end + 0.01, 0, 1, linear),
    })),
    // Sparks burst out from the centre as the gems line up.
    sparks: SPARKS.map((s) => ({
      angle: `${(s.angle * 180) / Math.PI}deg`,
      dist: track(p, ALIGNED, end, 30 * u, (30 + s.speed * 1.4) * u, (x) => 1 - Math.pow(1 - x, 3)),
      opacity: p.interpolate({ inputRange: [0, at(ALIGNED), at(ALIGNED + 0.006), at(end), 1], outputRange: [0, 0, 1, 0, 0], extrapolate: 'clamp' }),
      spin: track(p, ALIGNED, end, s.spin, s.spin + 165, linear, 'deg'),
      scale: track(p, ALIGNED, end, 1.4, 0.5, linear),
    })),
  };
}

export const VaultOpen = memo(function VaultOpen({ onDone }: { onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const [p] = useState(() => new Animated.Value(0)); // 0 = closed, 1 = fully open
  // Built once per screen size, not on every render of the app around it.
  const a = useMemo(() => build(p, width, height), [p, width, height]);

  useEffect(() => {
    let cancelled = false;
    const finish = () => {
      if (cancelled) return;
      cancelled = true;
      onDone();
    };
    const anim = Animated.timing(p, { toValue: 1, duration: VAULT_OPEN_MS, easing: Easing.linear, useNativeDriver: true });
    anim.start(({ finished }) => {
      if (finished) finish();
    });
    const safety = setTimeout(finish, VAULT_OPEN_MS + 500);
    return () => {
      cancelled = true;
      clearTimeout(safety);
      anim.stop();
    };
  }, [p, onDone]);

  const { size, u } = a;
  const box = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size };
  return (
    <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg, opacity: a.shade }]} />
      <Animated.Image
        source={IMG.aura}
        style={{ position: 'absolute', left: width / 2 - size * 0.9, top: height / 2 - size * 0.9, width: size * 1.8, height: size * 1.8, opacity: a.shade }}
      />
      <Animated.View
        style={{
          position: 'absolute',
          left: (width - size) / 2,
          top: (height - size) / 2,
          width: size,
          height: size,
          opacity: a.doorFade,
          // Hinged on the vault's left edge; the camera distance grows with the vault (iPad).
          transformOrigin: [8 * u, size / 2, 0],
          transform: [{ perspective: size * 1.8 }, { rotateY: a.doorTurn }],
        }}
      >
        <Image source={IMG.plate} style={box} />
        <Animated.Image source={IMG.bolts} style={[box, { transform: [{ scale: a.bolts }] }]} />
        <Image source={IMG.face} style={box} />
        {RINGS.map((r, i) => {
          const d = r.radius * 2 * u;
          const ar = a.rings[i];
          return (
            <View key={i} style={box} pointerEvents="none">
              <Animated.Image source={RING_IMG[i]} style={[box, { transform: [{ rotate: ar.turn }] }]} />
              {/* The ring flashes as it locks in, and its gem stays lit. */}
              <Animated.View
                style={{
                  position: 'absolute',
                  left: (size - d) / 2,
                  top: (size - d) / 2,
                  width: d,
                  height: d,
                  borderRadius: d / 2,
                  borderWidth: 5 * u,
                  borderColor: '#FFF3C4',
                  opacity: ar.pulse,
                  transform: [{ scale: ar.pulseGrow }],
                }}
              />
              <Animated.View
                style={{
                  position: 'absolute',
                  left: size / 2 - 5 * u,
                  top: size / 2 - (r.radius + 5) * u,
                  width: 10 * u,
                  height: 10 * u,
                  backgroundColor: '#FFFFFF',
                  opacity: ar.lit,
                  transform: [{ rotate: '45deg' }],
                }}
              />
            </View>
          );
        })}
        <Animated.View
          style={{ position: 'absolute', left: size / 2 - 5 * u, top: size / 2 - 170 * u, width: 10 * u, height: 120 * u, borderRadius: 5 * u, backgroundColor: '#FFF6D0', opacity: a.beam }}
        />
        <Image source={IMG.top} style={box} />
        <Animated.Image source={IMG.key} style={[box, { transform: [{ rotate: a.key }] }]} />
        <Animated.Image source={IMG.glow} style={[box, { opacity: a.glow }]} />
      </Animated.View>
      {a.sparks.map((s, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: width / 2 - 3 * u,
            top: height / 2 - 13 * u,
            width: 6 * u,
            height: 6 * u,
            backgroundColor: '#FFF3C4',
            opacity: s.opacity,
            // Turn to the spark's direction, fly out along it, then spin in place.
            transform: [{ rotate: s.angle }, { translateX: s.dist }, { rotate: s.spin }, { scale: s.scale }],
          }}
        />
      ))}
    </View>
  );
});
