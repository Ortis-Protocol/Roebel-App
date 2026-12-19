import React, { useEffect, useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { ShimmerLine } from './Shimmer';

/** After this long the line says that the answer takes a while. */
const LONG_WAIT_MS = 8000;

export type TypingIndicatorProps = {
  /** Who is thinking; for chats with several agents. */
  name?: string;
  style?: StyleProp<ViewStyle>;
};

/** The agent is working on an answer: one shimmering line of text. */
export function TypingIndicator({ name, style }: TypingIndicatorProps) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const label = `${name ? `${name} denkt` : 'Denkt'} ${long ? 'noch ' : ''}nach …`;
  return <ShimmerLine label={label} textStyle={{ fontSize: 16, lineHeight: 22 }} style={[{ alignSelf: 'flex-start' }, style]} />;
}

export default TypingIndicator;
