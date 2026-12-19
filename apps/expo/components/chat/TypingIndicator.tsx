import React, { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { BotAvatarSpec } from '@/lib/chat/types';
import { BotAvatar } from './BotAvatar';
import { ShimmerLine } from './Shimmer';

/** After this long the line says that the answer takes a while. */
const LONG_WAIT_MS = 8000;

export type TypingIndicatorProps = {
  /** The agent at work, animated in front of the line. */
  bot?: { name: string; avatar: BotAvatarSpec } | null;
  /** Who is thinking; for chats with several agents. */
  name?: string;
  /** What the agent is doing, e.g. "Schaut in den Abfallkalender". */
  activity?: string;
  style?: StyleProp<ViewStyle>;
};

/** The agent is working on an answer: its picture and one shimmering line of text. */
export function TypingIndicator({ bot, name, activity, style }: TypingIndicatorProps) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const label = activity
    ? `${name ? `${name}: ` : ''}${activity} …`
    : `${name ? `${name} denkt` : 'Denkt'} ${long ? 'noch ' : ''}nach …`;
  return (
    <View style={[styles.row, style]}>
      {bot ? <BotAvatar spec={bot.avatar} name={bot.name} size={40} animate="writing" /> : null}
      <ShimmerLine label={label} textStyle={styles.text} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 10 },
  text: { fontSize: 16, lineHeight: 22 },
});

export default TypingIndicator;
