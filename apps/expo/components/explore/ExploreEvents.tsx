import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import type { EventRecord } from '@/lib/types';
import { EVENT_WHEN_LABELS, filterEventsByWhen, type EventWhen } from '@/lib/explore-events';
import { useInterestPreviews } from '@/hooks/useInterestPreviews';
import { ListCardSkeleton } from '@/components/skeleton/EntrySkeletons';
import ExploreEventListCard from './ExploreEventListCard';

const WHENS = Object.keys(EVENT_WHEN_LABELS) as EventWhen[];

/** Demnächst · Heute · Morgen · Wochenende, below the category tabs while Events is open. */
export function ExploreEventWhenPills({ value, onChange }: { value: EventWhen; onChange: (w: EventWhen) => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.pills}
    >
      {WHENS.map((w) => {
        const active = w === value;
        return (
          <Pressable
            key={w}
            onPress={() => {
              if (!active) Haptics.selectionAsync().catch(() => {});
              onChange(w);
            }}
            style={({ pressed }) => [
              styles.pill,
              // Selected = stone grey fill (Max 12-22), not black.
              active ? { backgroundColor: colors.border } : { borderColor: colors.border, borderWidth: 1 },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text
              style={[
                styles.pillText,
                active ? { color: colors.textPrimary } : { color: colors.textSecondary, fontFamily: fontFamily.medium },
              ]}
            >
              {EVENT_WHEN_LABELS[w]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const EMPTY_TEXT: Record<EventWhen, string> = {
  upcoming: 'Gerade stehen keine Events an.',
  today: 'Heute ist nichts eingetragen.',
  tomorrow: 'Morgen ist nichts eingetragen.',
  weekend: 'Am Wochenende ist nichts eingetragen.',
};

type ListProps = {
  events: EventRecord[];
  when: EventWhen;
  loading: boolean;
  onShowAll: () => void;
  /** Cards mounted so far; grows in batches while scrolling (explore.tsx). */
  limit: number;
};

/** The Events tab of Erkunden: one long list of big event cards. */
export function ExploreEventsList({ events, when, loading, onShowAll, limit }: ListProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const all = useMemo(() => filterEventsByWhen(events, when), [events, when]);
  const list = useMemo(() => all.slice(0, limit), [all, limit]);
  useInterestPreviews(list);

  if (loading) {
    return (
      <View style={styles.top}>
        <ListCardSkeleton />
      </View>
    );
  }

  return (
    // Keyed by the pill: switching fades the old list out and the new one in.
    <Animated.View key={when} entering={FadeIn.duration(220)} exiting={FadeOut.duration(120)} style={styles.top}>
      {list.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{EMPTY_TEXT[when]}</Text>
          {when !== 'upcoming' ? (
            <Pressable
              onPress={onShowAll}
              style={({ pressed }) => [styles.outline, { borderColor: colors.border }, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={[styles.outlineText, { color: colors.textPrimary }]}>Alle kommenden Events</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        list.map((e) => <ExploreEventListCard key={e.id} event={e} />)
      )}

      <Pressable
        onPress={() => router.push('/events')}
        style={({ pressed }) => [styles.outline, { borderColor: colors.border }, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        <Text style={[styles.outlineText, { color: colors.textSecondary }]}>Zum Eventkalender</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pills: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    gap: 8,
  },
  pill: {
    height: 34,
    paddingHorizontal: 15,
    borderRadius: 17,
    justifyContent: 'center',
  },
  pillText: {
    fontFamily: fontFamily.semiBold,
    fontSize: 13,
  },
  pressed: {
    opacity: 0.7,
  },
  top: {
    paddingTop: 16,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 32,
    gap: 4,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 15,
    textAlign: 'center',
  },
  outline: {
    alignSelf: 'center',
    marginTop: 12,
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: 'center',
  },
  outlineText: {
    fontFamily: fontFamily.medium,
    fontSize: 14,
  },
});
