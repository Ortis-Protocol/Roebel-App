// After a successor accepted an organisation (Inhaberschaft übergeben), the organisation's Safe
// still belongs to the previous owner. This card lets the previous owner pass it on with one
// confirmation, and tells the successor where things stand. Renders nothing for organisations
// that are not registered onchain.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Address } from 'viem';
import { useTheme } from '@/context/ThemeContext';
import { useGnosisWallet } from '@/context/GnosisWalletContext';
import { orgRegistryGnosisAddress } from '@/constants/gnosis';
import { readOrgChainState, readOrgSafeStatus } from '@/lib/org-safe/chain';
import { isOrgSafePreviewAllowed } from '@/lib/org-safe/gate';
import { handoverBlocker, handoverCall, orgIdFromUuid, type HandoverAfter, type OrgChainState } from '@/lib/org-safe/ops';
import { sendOrgCalls } from '@/lib/org-safe/send';
import { classifySendError } from '@/lib/org-safe/send-errors';

type Props = {
  orgUuid: string;
  from: { wallet_address: string; username: string | null };
  to: { wallet_address: string; username: string | null };
  fromAfter: HandoverAfter;
};

type Stage = 'hidden' | 'open' | 'done' | 'manual';

export default function HandoverSafeStep({ orgUuid, from, to, fromAfter }: Props) {
  const { colors } = useTheme();
  const { gnosisAccount } = useGnosisWallet();
  const me = gnosisAccount?.address?.toLowerCase() ?? '';
  const [chain, setChain] = useState<OrgChainState | null>(null);
  const [stage, setStage] = useState<Stage>('hidden');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!(await isOrgSafePreviewAllowed())) return;
    const orgId = orgIdFromUuid(orgUuid);
    const status = await readOrgSafeStatus(orgId);
    if (status.kind !== 'registered') return;
    const state = await readOrgChainState(orgId, status.safe, [from.wallet_address, to.wallet_address]);
    setChain(state);
    const blocker = handoverBlocker(state, from.wallet_address, to.wallet_address);
    if (blocker === null) setStage('open');
    else if (blocker === 'needs_more_signers') setStage('manual');
    else setStage(state.owners.some((o) => o.toLowerCase() === to.wallet_address.toLowerCase()) ? 'done' : 'hidden');
  }, [orgUuid, from.wallet_address, to.wallet_address]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  if (stage === 'hidden' || !chain) return null;

  const fromName = from.username ?? 'Die bisherige Inhaberin oder der bisherige Inhaber';
  const toName = to.username ?? 'die neue Person';
  const iAmPrevious = me === from.wallet_address.toLowerCase();

  const confirm = async () => {
    if (!gnosisAccount || busy) return;
    setBusy(true);
    setError(null);
    try {
      const call = handoverCall({
        state: chain,
        registry: orgRegistryGnosisAddress as Address,
        orgId: orgIdFromUuid(orgUuid),
        from: from.wallet_address,
        to: to.wallet_address,
        fromAfter,
      });
      await sendOrgCalls(gnosisAccount, [call]);
      await load();
    } catch (e) {
      const outcome = classifySendError(e);
      if (outcome === 'unknown') {
        setError('Wir wissen noch nicht, ob es geklappt hat. Bitte warte kurz und öffne die Seite neu, statt es gleich noch einmal zu versuchen.');
      } else if (outcome !== 'rejected') {
        setError('Das hat nicht geklappt. Es wurde nichts geändert.');
      }
    } finally {
      setBusy(false);
    }
  };

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];

  if (stage === 'done') {
    return (
      <View style={card}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Auch onchain übergeben</Text>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          Die Organisation gehört jetzt auch im öffentlichen Register zu {toName}. Jede andere App kann das nachprüfen.
        </Text>
      </View>
    );
  }

  if (stage === 'manual') {
    return (
      <View style={card}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Onchain noch offen</Text>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          Eure Organisation braucht mehrere Unterschriften. Übergebt sie gemeinsam unter Einstellungen → Onchain-Organisation.
        </Text>
      </View>
    );
  }

  if (!iAmPrevious) {
    return (
      <View style={card}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Ein Schritt fehlt noch</Text>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          {fromName} muss die Übergabe noch einmal bestätigen, damit die Organisation auch im öffentlichen Register dir gehört. In Ortis kannst du schon alles verwalten.
        </Text>
      </View>
    );
  }

  return (
    <View style={card}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>Ein Schritt fehlt noch</Text>
      <Text style={[styles.text, { color: colors.textSecondary }]}>
        Im öffentlichen Register gehört die Organisation noch dir. Bestätige einmal, dann gehört sie auch dort {toName}.
      </Text>
      {error ? <Text style={[styles.text, { color: colors.error }]}>{error}</Text> : null}
      <Pressable
        onPress={confirm}
        disabled={busy}
        style={[styles.cta, { backgroundColor: colors.primary }]}
        accessibilityRole="button"
        accessibilityLabel="Übergabe bestätigen"
      >
        {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Übergabe bestätigen</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  title: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  text: { fontSize: 13, lineHeight: 19, fontFamily: 'MonaSans-Regular' },
  cta: { borderRadius: 999, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  ctaText: { color: '#fff', fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
});
