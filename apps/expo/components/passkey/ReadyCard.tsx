/**
 * The card of a success moment ("Deine Wallet ist bereit." / "Dein Konto ist bereit."): the Ortis
 * mark, a name and one status badge. Flat Ortis look, primary surface; eases in once.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { OrtisMark } from '@/components/brand/OrtisMark';

type Props = {
  name: string;
  badge: string;
  /** false shows the badge with a warning icon ("Noch nicht gesichert"). */
  ok?: boolean;
};

export default function ReadyCard({ name, badge, ok = true }: Props) {
  const { colors } = useTheme();
  const fg = colors.primaryForeground;
  return (
    <Animated.View entering={FadeInDown.duration(420)} style={[styles.card, { backgroundColor: colors.primary }]}>
      <OrtisMark size={36} color={fg} />
      <View style={styles.bottom}>
        <Text style={[styles.name, { color: fg }]}>{name}</Text>
        <View style={[styles.badge, { borderColor: fg }]}>
          <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle-outline'} size={16} color={fg} />
          <Text style={[styles.badgeLabel, { color: fg }]}>{badge}</Text>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 8, aspectRatio: 1.6, borderRadius: 20, padding: 20, justifyContent: 'space-between' },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  name: { fontFamily: fontFamily.heading, fontSize: 24, lineHeight: 28, flexShrink: 1 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  badgeLabel: { fontFamily: fontFamily.semiBold, fontSize: 13 },
});
