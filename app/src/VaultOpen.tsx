import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

import { C } from './theme';

/** Whole open animation, start to finish. Kept under a second so unlocking never feels slow. */
export const VAULT_OPEN_MS = 700;
const DIAL_MS = 260; // the dial turns
const DOORS_MS = 440; // the two doors slide apart (starts as the dial finishes)

// Known ahead of time, so with Reduce Motion on the closed doors never flash for a frame.
let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled()
  .then((on) => (reduceMotion = on))
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => (reduceMotion = on));

/** False when the phone's Reduce Motion setting is on: then the vault simply opens. */
export const vaultOpenWanted = () => !reduceMotion;

/**
 * Vault doors over the freshly opened vault: the brass dial turns a quarter, then the two
 * doors slide apart to reveal the app. Drawn on top of the home screen, which is already
 * there underneath, so nothing waits for the animation. Taps are held until the doors are
 * open (never longer than a moment: a timer ends it even if the animation stalls).
 * With Reduce Motion on, App does not show it at all (see vaultOpenWanted).
 */
export function VaultOpen({ onDone }: { onDone: () => void }) {
  const { width } = useWindowDimensions();
  const [p] = useState(() => new Animated.Value(0)); // 0 = closed, 1 = fully open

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

  const turnEnd = DIAL_MS / VAULT_OPEN_MS;
  const doorStart = (VAULT_OPEN_MS - DOORS_MS) / VAULT_OPEN_MS;
  // Doors: ease-in-out over their own slice of the timeline, plus a few px past the edge.
  const half = width / 2;
  const leftX = p.interpolate({ inputRange: [0, doorStart, 1], outputRange: [0, 0, -(half + 8)], easing: Easing.inOut(Easing.cubic), extrapolate: 'clamp' });
  const rightX = Animated.multiply(leftX, -1);
  const dialTurn = p.interpolate({ inputRange: [0, turnEnd], outputRange: ['0deg', '90deg'], extrapolate: 'clamp' });
  const dialOpacity = p.interpolate({ inputRange: [0, doorStart, doorStart + 0.15], outputRange: [1, 1, 0], extrapolate: 'clamp' });
  const dialScale = p.interpolate({ inputRange: [0, turnEnd * 0.5, turnEnd, doorStart + 0.15], outputRange: [1, 1.04, 1, 1.15], extrapolate: 'clamp' });
  const glow = p.interpolate({ inputRange: [0, turnEnd, doorStart + 0.2], outputRange: [0, 0.5, 0], extrapolate: 'clamp' });
  const shade = p.interpolate({ inputRange: [0, doorStart, 1], outputRange: [0.35, 0.35, 0], extrapolate: 'clamp' });

  return (
    <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* A light shade over the app that lifts as the doors part. */}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: shade }]} />
      <Animated.View style={[st.door, { left: 0, width: half + 1, transform: [{ translateX: leftX }] }]}>
        <View style={[st.seam, { right: 0 }]} />
      </Animated.View>
      <Animated.View style={[st.door, { right: 0, width: half + 1, transform: [{ translateX: rightX }] }]}>
        <View style={[st.seam, { left: 0 }]} />
      </Animated.View>
      <View style={st.center}>
        <Animated.View style={[st.halo, { opacity: glow }]} />
        <Animated.View style={[st.dial, { opacity: dialOpacity, transform: [{ scale: dialScale }, { rotate: dialTurn }] }]}>
          {[0, 60, 120].map((deg) => (
            <View key={deg} style={[st.spoke, { transform: [{ rotate: `${deg}deg` }] }]} />
          ))}
          <View style={st.hub} />
        </Animated.View>
      </View>
    </View>
  );
}

const DIAL = 112;
const st = StyleSheet.create({
  door: { position: 'absolute', top: 0, bottom: 0, backgroundColor: C.surface },
  seam: { position: 'absolute', top: 0, bottom: 0, width: 1.5, backgroundColor: C.brassDim },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: DIAL * 1.7, height: DIAL * 1.7, borderRadius: DIAL * 0.85, backgroundColor: C.brass },
  dial: {
    width: DIAL,
    height: DIAL,
    borderRadius: DIAL / 2,
    borderWidth: 3,
    borderColor: C.brass,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spoke: { position: 'absolute', width: DIAL - 22, height: 5, borderRadius: 2.5, backgroundColor: C.brass },
  hub: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.brass, borderWidth: 4, borderColor: C.bg },
});
