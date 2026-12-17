import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import PressableScale from '@/components/PressableScale';
import type { ConnectorService } from '@/lib/chat/connector-catalog';
import { chatFont, useChatTokens } from '../tokens';
import { ServiceLogo } from './ServiceLogo';

export type TileState = 'open' | 'connected' | 'broken' | 'soon';
const STATE_LABEL: Record<TileState, string> = { open: 'nicht verbunden', connected: 'verbunden', broken: 'Verbindung gestört', soon: 'bald verfügbar' };

/** One service in the directory grid. */
export function ServiceTile({ service, label, state, width, onPress }: {
  service: ConnectorService; label?: string; state: TileState; width: number; onPress: () => void;
}) {
  const t = useChatTokens();
  const name = label ?? service.name;
  const marked = state === 'connected' || state === 'broken';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${STATE_LABEL[state]}`}
      accessibilityState={{ disabled: state === 'soon' }}
      disabled={state === 'soon'}
      haptic="selection"
      onPress={onPress}
      style={[styles.tile, { width, backgroundColor: t.surface }]}
    >
      <View style={state === 'soon' ? styles.dimmed : null}>
        <ServiceLogo service={service} size={46} />
        {marked ? (
          <View style={[styles.mark, { borderColor: t.surface, backgroundColor: state === 'connected' ? t.check : t.recordingRed }]}>
            <Feather name={state === 'connected' ? 'check' : 'alert-circle'} size={11} color="#FFFFFF" />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={[styles.name, { color: state === 'soon' ? t.textSecondary : t.textPrimary }]}>{name}</Text>
      {state === 'soon' ? <Text style={[styles.soon, { color: t.textSecondary }]}>Bald</Text> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  tile: { height: 108, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  dimmed: { opacity: 0.35 },
  mark: { position: 'absolute', right: -5, bottom: -4, width: 21, height: 21, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: chatFont.medium, fontSize: 14, lineHeight: 18, marginTop: 10, textAlign: 'center' },
  soon: { fontFamily: chatFont.regular, fontSize: 12, lineHeight: 14 },
});
