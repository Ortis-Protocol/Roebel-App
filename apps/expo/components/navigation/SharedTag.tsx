import React from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import Animated, { SharedTransitionBoundary } from 'react-native-reanimated';
import { useIsFocused } from 'expo-router';
import { useSharedTransitionsEnabled } from '@/lib/navigation/sharedTransitions';

/**
 * A view that travels between screens: the same `tag` on a card and on the
 * detail page makes Reanimated morph one into the other on navigation.
 * Renders a plain View while shared transitions are off (iOS, kill switch).
 */
export function SharedTag({
  tag,
  style,
  children,
  ...rest
}: ViewProps & { tag: string; style?: StyleProp<ViewStyle> }) {
  const enabled = useSharedTransitionsEnabled();
  if (!enabled) {
    return (
      <View style={style} {...rest}>
        {children}
      </View>
    );
  }
  return (
    <Animated.View sharedTransitionTag={tag} style={style} {...rest}>
      {children}
    </Animated.View>
  );
}

/**
 * Scopes shared tags to the focused screen. Tabs stay mounted (freezeOnBlur),
 * so without this a hidden tab's card with the same tag could be picked as
 * the transition source. Wrap every screen that renders SharedTags.
 */
export function ScreenTransitionBoundary({ children }: { children: React.ReactNode }) {
  const enabled = useSharedTransitionsEnabled();
  const focused = useIsFocused();
  if (!enabled) return <>{children}</>;
  return <SharedTransitionBoundary isActive={focused}>{children}</SharedTransitionBoundary>;
}
