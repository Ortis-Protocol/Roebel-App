import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';

export type PostingJob =
  | { phase: 'posting'; scheduled: boolean; thumbnail: string | null }
  | { phase: 'done'; postId: string }
  | { phase: 'scheduled'; label: string }
  | { phase: 'error'; message: string };

type Props = {
  job: PostingJob | null;
  /** "Ansehen" (done, scheduled) or "Bearbeiten" (error). */
  onAction: () => void;
  onDismiss: () => void;
};

const HIDE_AFTER_MS = { done: 5000, scheduled: 5000, error: 9000 } as const;

/**
 * Status bar above the tab bar while a post is on its way: spinner while
 * posting, then the result with one action. Lives at the app root, so it
 * stays put whatever screen the person moves to.
 */
export default function PostingSnackbar({ job, onAction, onDismiss }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(0);
  // Keeps the last job on screen while the bar fades out.
  const [shown, setShown] = useState<PostingJob | null>(job);
  if (job && job !== shown) setShown(job);

  useEffect(() => {
    progress.set(withTiming(job ? 1 : 0, { duration: 200 }));
    if (!job) {
      const t = setTimeout(() => setShown(null), 220);
      return () => clearTimeout(t);
    }
    if (job.phase === 'posting') return;
    const t = setTimeout(onDismiss, HIDE_AFTER_MS[job.phase]);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  const style = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateY: (1 - progress.get()) * 16 }],
  }));

  if (!shown) return null;

  const fg = colors.background;
  let message: string;
  let action: string | null = null;
  if (shown.phase === 'posting') message = shown.scheduled ? 'Wird geplant …' : 'Wird gepostet …';
  else if (shown.phase === 'done') {
    message = 'Beitrag veröffentlicht';
    action = 'Ansehen';
  } else if (shown.phase === 'scheduled') {
    message = `Wird ${shown.label} gepostet`;
    action = 'Ansehen';
  } else {
    message = shown.message;
    action = 'Bearbeiten';
  }

  return (
    <Animated.View
      pointerEvents={job ? 'box-none' : 'none'}
      style={[styles.wrap, { bottom: insets.bottom + 76 }, style]}
    >
      <View
        style={[styles.bar, { backgroundColor: colors.textPrimary }]}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
      >
        <View style={styles.icon}>
          {shown.phase === 'posting' ? (
            <ActivityIndicator size="small" color={fg} />
          ) : (
            <Ionicons
              name={
                shown.phase === 'done'
                  ? 'checkmark-circle-outline'
                  : shown.phase === 'scheduled'
                    ? 'time-outline'
                    : 'alert-circle-outline'
              }
              size={22}
              color={fg}
            />
          )}
        </View>
        <Text style={[styles.message, { color: fg }]} numberOfLines={2}>
          {message}
        </Text>
        {shown.phase === 'posting' && shown.thumbnail ? (
          <Image source={{ uri: shown.thumbnail }} style={styles.thumb} contentFit="cover" />
        ) : null}
        {action ? (
          <Pressable onPress={onAction} hitSlop={10} style={styles.action} accessibilityRole="button">
            <Text style={[styles.actionText, { color: fg }]}>{action}</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 9998,
  },
  bar: {
    minHeight: 56,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    width: 24,
    alignItems: 'center',
  },
  message: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: 'MonaSans-Medium',
  },
  thumb: {
    width: 36,
    height: 36,
    borderRadius: 8,
  },
  action: {
    paddingVertical: 6,
    paddingLeft: 4,
  },
  actionText: {
    fontSize: 15,
    fontFamily: 'MonaSans-SemiBold',
  },
});
