import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useChatTokens } from './tokens';

export type ComposerFadeProps = {
  /** Height of the standing fade behind the composer, from the bottom of the page. */
  height: number;
  /** Someone is typing or speaking: the page behind steps back. */
  focused: boolean;
  /** How far the fade reaches when focused: a distance above `height`, or the whole page. */
  reach?: number | 'page';
};

/** Fades the page out behind the composer, further while it is in use. Takes no touches. */
export function ComposerFade({ height, focused, reach = 160 }: ComposerFadeProps) {
  const t = useChatTokens();
  const shown = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    shown.set(withTiming(focused ? 1 : 0, { duration: 240 }));
  }, [focused, shown]);
  const focusStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const clear = `${t.background}00` as const;

  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[styles.fade, reach === 'page' ? styles.page : { height: height + reach }, focusStyle]}
      >
        <LinearGradient
          colors={reach === 'page' ? [`${t.background}99`, `${t.background}F2`] : [clear, `${t.background}E6`, t.background]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <LinearGradient
        pointerEvents="none"
        colors={[clear, t.background]}
        locations={[0, 0.45]}
        style={[styles.fade, { height }]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  page: { top: 0 },
});

export default ComposerFade;
