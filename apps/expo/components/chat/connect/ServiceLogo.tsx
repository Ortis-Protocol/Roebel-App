import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { CONNECTOR_GLYPHS } from '@/lib/chat/connector-glyphs';
import type { ConnectorService } from '@/lib/chat/connector-catalog';
import { chatFont, useChatTokens } from '../tokens';

const GOOGLE = require('@/assets/images/google.png');

/** Round brand disc: white glyph on the brand colour, an initial where no free glyph exists. */
export function ServiceLogo({ service, size }: { service: ConnectorService; size: number }) {
  const t = useChatTokens();
  const ink = service.ink ?? '#FFFFFF';
  const glyph = CONNECTOR_GLYPHS[service.id];
  const mark = Math.round(size * 0.5);
  return (
    <View
      accessible={false}
      style={[
        styles.disc,
        // The hairline keeps white and near-black discs readable on cards of the same tone.
        { width: size, height: size, borderRadius: size / 2, backgroundColor: service.color, borderColor: t.separator },
      ]}
    >
      {service.id === 'google' ? (
        <Image source={GOOGLE} style={{ width: mark, height: mark }} contentFit="contain" accessible={false} />
      ) : glyph ? (
        <Svg width={mark} height={mark} viewBox="0 0 24 24">
          <Path d={glyph} fill={ink} />
        </Svg>
      ) : (
        <Text allowFontScaling={false} style={[styles.initial, { color: ink, fontSize: size * 0.46, lineHeight: size * 0.58 }]}>
          {service.name.slice(0, 1)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  initial: { fontFamily: chatFont.bold, textAlign: 'center' },
});
