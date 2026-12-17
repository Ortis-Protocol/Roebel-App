import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { DynamicTray, TRAY_INNER_RADIUS, useTray } from '@/components/ui/DynamicTray';
import { AmountInput } from '@/components/ui/AmountInput';
import { Button, type ButtonStatus } from '@/components/ui/Button';
import PressableScale from '@/components/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { useRoebelTaler } from '@/hooks/useRoebelTaler';
import { parseTalerAmount } from '@/lib/roebel-taler';
import { formatAmountDisplay, parseAmount } from '@/lib/amount-input';
import { fontFamily } from '@/constants/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  peerName: string;
  /** Sheet heading; defaults to the chat wording. */
  title?: string;
  /** Executes the transfer + receipt message. Throws on failure. */
  onSend: (amountRaw: bigint, amountDecimal: number) => Promise<void>;
};

const QUICK_AMOUNTS = ['1', '5', '10'];
/** How long "Gesendet" stays on the button before the tray closes. */
const SUCCESS_HOLD_MS = 700;

/**
 * Sending Röbel Münzen inside a chat, as a two-step tray:
 *   1. Betrag — own keypad (no system keyboard), quick amounts, the balance
 *      as the limit (going over shakes and warns).
 *   2. Bestätigen — who / how much, then the send button morphs
 *      loading → "Gesendet" and the tray closes.
 * The tray cannot be dismissed while the transfer runs. Transfer mechanics
 * are the wallet's (gasless group-token transfer) via `onSend`.
 */
export default function MuenzenSendSheet({
  visible,
  onClose,
  peerName,
  title = 'Röbel Münzen senden',
  onSend,
}: Props) {
  const [busy, setBusy] = useState(false);

  return (
    <DynamicTray
      visible={visible}
      onClose={() => {
        if (!busy) onClose();
      }}
      dismissible={!busy}
      initialStep="amount"
      steps={{
        amount: { title, render: () => <AmountStep peerName={peerName} /> },
        confirm: {
          title: 'Bestätigen',
          render: (p) => (
            <ConfirmStep
              amount={String(p.amount ?? '')}
              peerName={peerName}
              onSend={onSend}
              onBusy={setBusy}
            />
          ),
        },
      }}
    />
  );
}

function AmountStep({ peerName }: { peerName: string }) {
  const { colors } = useTheme();
  const tray = useTray();
  const { groupBalance } = useRoebelTaler();
  const [raw, setRaw] = useState('');
  const available = groupBalance.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <View style={styles.step}>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
        an {peerName}
      </Text>
      <AmountInput
        value={raw}
        onChangeValue={setRaw}
        max={groupBalance}
        unit="Münzen"
        caption={`Verfügbar: ${available}`}
        overMaxCaption="Nicht genug Röbel Münzen"
        fontSize={48}
      />
      <View style={styles.quickRow}>
        {QUICK_AMOUNTS.map((q) => {
          const tooMuch = Number(q) > groupBalance;
          return (
            <PressableScale
              key={q}
              haptic="selection"
              disabled={tooMuch}
              onPress={() => setRaw(q)}
              accessibilityRole="button"
              accessibilityLabel={`${q} Münzen`}
              style={[
                styles.quickChip,
                { backgroundColor: colors.surfaceSecondary, opacity: tooMuch ? 0.4 : 1 },
              ]}
            >
              <Text style={[styles.quickChipText, { color: colors.textPrimary }]}>{q}</Text>
            </PressableScale>
          );
        })}
      </View>
      <Button
        title="Weiter"
        disabled={parseAmount(raw) <= 0}
        onPress={() => tray.push('confirm', { amount: raw.replace(/,$/, '') })}
      />
    </View>
  );
}

function ConfirmStep({
  amount,
  peerName,
  onSend,
  onBusy,
}: {
  amount: string;
  peerName: string;
  onSend: Props['onSend'];
  onBusy: (busy: boolean) => void;
}) {
  const { colors } = useTheme();
  const tray = useTray();
  const { groupBalanceRaw } = useRoebelTaler();
  const [status, setStatus] = useState<ButtonStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    let raw: bigint;
    try {
      raw = parseTalerAmount(amount);
    } catch {
      setError('Bitte einen gültigen Betrag eingeben');
      setStatus('error');
      return;
    }
    if (raw <= 0n || raw > groupBalanceRaw) {
      setError(raw <= 0n ? 'Bitte einen Betrag eingeben' : 'Nicht genug Röbel Münzen');
      setStatus('error');
      return;
    }
    setStatus('loading');
    onBusy(true);
    try {
      await onSend(raw, parseAmount(amount));
      setStatus('success');
      onBusy(false);
      setTimeout(tray.dismiss, SUCCESS_HOLD_MS);
    } catch (err) {
      console.error('Münzen senden fehlgeschlagen:', err);
      onBusy(false);
      setError('Senden fehlgeschlagen. Bitte erneut versuchen.');
      setStatus('error');
    }
  };

  return (
    <View style={styles.step}>
      <View style={[styles.summary, { backgroundColor: colors.surface }]}>
        <Row label="An" value={peerName} />
        <Row label="Betrag" value={`${formatAmountDisplay(amount)} Münzen`} />
        <Row label="Gebühr" value="Keine" />
      </View>
      {error ? (
        <Text style={[styles.error, { color: colors.error }]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button
        title={status === 'error' ? 'Erneut senden' : 'Jetzt senden'}
        loadingTitle="Wird gesendet …"
        successTitle="Gesendet"
        errorTitle="Erneut senden"
        status={status}
        haptic="medium"
        onPress={status === 'success' ? undefined : send}
      />
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: colors.textPrimary }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { gap: 16, paddingTop: 4 },
  subtitle: { fontFamily: fontFamily.regular, fontSize: 14, textAlign: 'center', marginTop: -8 },
  quickRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: -4 },
  quickChip: {
    minWidth: 56,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipText: { fontFamily: fontFamily.semiBold, fontSize: 15 },
  summary: { padding: 16, gap: 12, borderRadius: TRAY_INNER_RADIUS },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  rowLabel: { fontFamily: fontFamily.regular, fontSize: 15 },
  rowValue: { fontFamily: fontFamily.semiBold, fontSize: 15, flexShrink: 1, textAlign: 'right' },
  error: { fontFamily: fontFamily.medium, fontSize: 14, textAlign: 'center' },
});
