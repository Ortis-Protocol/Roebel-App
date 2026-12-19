import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { readContract } from 'thirdweb';
import { chatFont, useChatTokens } from '@/components/chat/tokens';
import { governorContract } from '@/constants/thirdweb';
import { useSnackbar } from '@/context/SnackbarContext';
import { supabase } from '@/lib/supabase';
import {
  FRACTION_COLOR,
  FRACTION_LABEL,
  disableReminder,
  enableReminder,
  getReminderEnabled,
} from '@/lib/abfallkalender-reminders';
import { getProposalStateName } from '@/lib/governance-utils';
import { ProposalState } from '@/lib/governance-types';
import { pickProposalTitle } from '@/lib/proposal-display';
import {
  canStillRemind,
  pickSurvey,
  pickupDays,
  pickupTiming,
  plainSummary,
  surveyResult,
  type PickupRow,
  type SurveyRow,
} from '@/lib/assistant/live-cards';

const WASTE_ART = require('../../assets/illustration/profile/trash.png');
const SURVEY_ART = require('../../assets/illustration/profile/02.png');
const ROEBEL_WASTE_NODE = 12236;

/** Card frame: illustration, text, and the whole card opens the full screen. */
function Card({
  art,
  label,
  headline,
  headlineLines = 1,
  detail,
  onPress,
  children,
}: {
  art: ImageSourcePropType;
  label: string;
  headline: string;
  headlineLines?: number;
  detail?: string;
  onPress: () => void;
  children?: React.ReactNode;
}) {
  const t = useChatTokens();
  return (
    <View style={[styles.card, { backgroundColor: t.chipBackground }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[label, headline, detail].filter(Boolean).join('. ')}
        onPress={onPress}
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Image source={art} style={styles.art} resizeMode="contain" />
        <View style={styles.texts}>
          <Text style={[styles.label, { color: t.textSecondary }]}>{label}</Text>
          <Text numberOfLines={headlineLines} style={[styles.headline, { color: t.textPrimary }]}>
            {headline}
          </Text>
          {detail ? (
            <Text numberOfLines={2} style={[styles.detail, { color: t.textSecondary }]}>
              {detail}
            </Text>
          ) : null}
        </View>
        <Feather name="chevron-right" size={20} color={t.textTertiary} />
      </Pressable>
      {children}
    </View>
  );
}

/** Next collection in Röbel: which bins, when, and a reminder for the evening before. */
export function WasteCard() {
  const t = useChatTokens();
  const router = useRouter();
  const { showSnackbar } = useSnackbar();
  const { data, isPending } = useQuery({
    queryKey: ['assistant', 'waste', ROEBEL_WASTE_NODE],
    queryFn: async (): Promise<PickupRow[]> => {
      const { data: rows, error } = await supabase
        .from('waste_collection')
        .select('pickup_date, fraction')
        .eq('node_id', ROEBEL_WASTE_NODE)
        .gte('pickup_date', format(new Date(), 'yyyy-MM-dd'))
        .order('pickup_date', { ascending: true })
        .limit(12);
      if (error) throw error;
      return (rows ?? []) as PickupRow[];
    },
  });

  const now = new Date();
  const [next, after] = pickupDays(data ?? [], now);
  const fractionKey = next?.fractions.join(',') ?? '';
  const [reminding, setReminding] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!fractionKey) return;
    let alive = true;
    Promise.all((fractionKey.split(',') as PickupRow['fraction'][]).map(getReminderEnabled))
      .then((on) => alive && setReminding(on.every(Boolean)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [fractionKey]);

  const open = () => router.push('/abfallkalender' as Href);
  if (!next) {
    return (
      <Card
        art={WASTE_ART}
        label="Abfallkalender"
        headline={isPending ? 'Wird geladen …' : 'Termine ansehen'}
        detail={isPending ? undefined : 'Gerade ist kein nächster Termin bekannt.'}
        onPress={open}
      />
    );
  }

  const timing = pickupTiming(next.date, now);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    Haptics.selectionAsync().catch(() => {});
    try {
      if (reminding) {
        for (const f of next.fractions) await disableReminder(f);
        setReminding(false);
      } else {
        const { granted } = await Notifications.requestPermissionsAsync();
        if (!granted) {
          showSnackbar({ message: 'Bitte erlaube Mitteilungen in den Einstellungen.' });
          return;
        }
        for (const f of next.fractions) await enableReminder(f);
        setReminding(true);
        showSnackbar({ message: 'Du wirst am Abend vorher um 19 Uhr erinnert.' });
      }
    } catch {
      showSnackbar({ message: 'Die Erinnerung konnte nicht geändert werden.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card art={WASTE_ART} label="Abfallkalender" headline={timing.headline} detail={timing.detail} onPress={open}>
      <View style={styles.footer}>
        <View style={styles.bins}>
          {next.fractions.map((f) => (
            <View key={f} style={[styles.bin, { backgroundColor: t.surface }]}>
              <View style={[styles.binDot, { backgroundColor: FRACTION_COLOR[f] }]} />
              <Text style={[styles.binText, { color: t.textPrimary }]}>{FRACTION_LABEL[f]}</Text>
            </View>
          ))}
        </View>
        {reminding || canStillRemind(next.date, now) ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: reminding, busy }}
            accessibilityLabel="Am Abend vorher erinnern"
            hitSlop={6}
            onPress={toggle}
            style={({ pressed }) => [
              styles.remind,
              { backgroundColor: reminding ? t.primaryButton : t.surface, opacity: pressed || busy ? 0.6 : 1 },
            ]}
          >
            <Ionicons
              name={reminding ? 'notifications' : 'notifications-outline'}
              size={16}
              color={reminding ? t.primaryButtonText : t.textPrimary}
            />
            <Text style={[styles.binText, { color: reminding ? t.primaryButtonText : t.textPrimary }]}>
              {reminding ? 'Erinnerung an' : 'Erinnern'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {after ? (
        <Text style={[styles.after, { color: t.textSecondary }]}>
          Danach {format(parseISO(after.date), 'EEE, d. MMM', { locale: de })}:{' '}
          {after.fractions.map((f) => FRACTION_LABEL[f]).join(', ')}
        </Text>
      ) : null}
    </Card>
  );
}

/** The Bürgerumfrage that is open for voting, or the latest one with its result. */
export function SurveyCard() {
  const t = useChatTokens();
  const router = useRouter();
  const { data: rows, isPending } = useQuery({
    queryKey: ['assistant', 'surveys'],
    queryFn: async (): Promise<SurveyRow[]> => {
      const { data, error } = await supabase
        .from('proposals')
        .select('proposal_id, blockchain_proposal_id, title, summary, state, for_votes, against_votes, abstain_votes')
        .order('created_at', { ascending: false })
        .limit(5);
      if (error) throw error;
      return (data ?? []) as SurveyRow[];
    },
  });
  const ids = (rows ?? []).map((r) => r.proposal_id).join(',');
  const { data: live } = useQuery({
    queryKey: ['assistant', 'survey-states', ids],
    enabled: !!ids,
    queryFn: async (): Promise<Record<string, number>> => {
      const out: Record<string, number> = {};
      await Promise.all(
        (rows ?? []).map(async (r) => {
          if (!r.blockchain_proposal_id) return;
          try {
            out[r.proposal_id] = Number(
              await readContract({
                contract: governorContract,
                method: 'function state(uint256 proposalId) view returns (uint8)',
                params: [BigInt(r.blockchain_proposal_id)],
              }),
            );
          } catch {
            // A survey of an earlier governor contract: its stored state stays.
          }
        }),
      );
      return out;
    },
  });

  const all = () => router.push('/governance' as Href);
  const picked = pickSurvey(rows ?? [], live ?? {});
  if (!picked) {
    return (
      <Card
        art={SURVEY_ART}
        label="Bürgerumfragen"
        headline={isPending ? 'Wird geladen …' : 'Umfragen ansehen'}
        onPress={all}
      />
    );
  }

  const { row, state, open } = picked;
  const result = open ? null : surveyResult(row);
  const passed = state === ProposalState.Succeeded || state === ProposalState.Executed || state === ProposalState.Queued;
  const detailHref = `/proposal/${row.proposal_id}` as Href;
  return (
    <Card
      art={SURVEY_ART}
      label={open ? 'Bürgerumfrage · Abstimmung läuft' : `Letzte Bürgerumfrage · ${getProposalStateName(state)}`}
      headline={pickProposalTitle(row)}
      headlineLines={2}
      detail={plainSummary(row.summary)}
      onPress={() => router.push(detailHref)}
    >
      {result ? (
        <View style={styles.result}>
          <View style={[styles.bar, { backgroundColor: t.optionBorder }]}>
            <View style={{ flex: result.yes, backgroundColor: passed ? t.check : t.textPrimary }} />
            <View style={{ flex: result.total - result.yes }} />
          </View>
          <Text style={[styles.after, styles.resultText, { color: t.textSecondary }]}>
            {result.yes} dafür · {result.no} dagegen{result.abstain ? ` · ${result.abstain} enthalten` : ''}
          </Text>
        </View>
      ) : null}
      <View style={styles.actions}>
        {open ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(detailHref)}
            style={({ pressed }) => [styles.remind, { backgroundColor: t.primaryButton, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.binText, { color: t.primaryButtonText }]}>Jetzt abstimmen</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          hitSlop={6}
          onPress={all}
          style={({ pressed }) => [styles.remind, { backgroundColor: t.surface, opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.binText, { color: t.textPrimary }]}>Alle Umfragen</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, padding: 14, gap: 12 },
  main: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  art: { width: 48, height: 48 },
  texts: { flex: 1, gap: 2 },
  label: { fontFamily: chatFont.medium, fontSize: 13, lineHeight: 17 },
  headline: { fontFamily: chatFont.semiBold, fontSize: 17, lineHeight: 22 },
  detail: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 19 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  bins: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flexShrink: 1 },
  bin: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, borderRadius: 16, paddingHorizontal: 10 },
  binDot: { width: 10, height: 10, borderRadius: 5 },
  binText: { fontFamily: chatFont.medium, fontSize: 13 },
  remind: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, borderRadius: 16, paddingHorizontal: 12 },
  after: { fontFamily: chatFont.regular, fontSize: 13, lineHeight: 17 },
  result: { gap: 6 },
  resultText: { fontVariant: ['tabular-nums'] },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
