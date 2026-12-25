import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import BottomDrawer from '@/components/BottomDrawer';
import { useTheme } from '@/context/ThemeContext';

/**
 * Keys are stored in `post_reports.reason` / forum reports and read by the
 * admin dashboard: keep existing keys, only add new ones.
 */
const REPORT_REASONS = [
  { key: 'spam', label: 'Spam' },
  { key: 'unlawful', label: 'Rechtswidriger Inhalt' },
  { key: 'hate', label: 'Hassrede oder verbotene Symbole' },
  { key: 'harassment', label: 'Mobbing oder Belästigung' },
  { key: 'violence', label: 'Gewalt oder Drohungen' },
  { key: 'inappropriate', label: 'Nacktheit oder sexuelle Inhalte' },
  { key: 'misinformation', label: 'Falschinformation' },
  { key: 'scam', label: 'Betrug oder Täuschung' },
  { key: 'privacy', label: 'Verletzung der Privatsphäre' },
  { key: 'intellectual_property', label: 'Verletzung von Urheber- oder Markenrechten' },
  { key: 'self_harm', label: 'Suizid oder Selbstverletzung' },
  { key: 'illegal_goods', label: 'Verkauf illegaler oder regulierter Waren' },
  { key: 'other', label: 'Etwas anderes' },
] as const;

type Props = {
  visible: boolean;
  onClose: () => void;
  onReport: (reason: string) => Promise<void>;
};

/** Tall report sheet: the full list of reasons scrolls under a fixed title. */
export default function ReportDrawer({ visible, onClose, onReport }: Props) {
  const { colors } = useTheme();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string | null>(null);

  const handleSelect = async (reason: string) => {
    setSelectedReason(reason);
    setIsSubmitting(true);
    try {
      await onReport(reason);
      onClose();
    } catch {
      // Error handled by parent via snackbar
    } finally {
      setIsSubmitting(false);
      setSelectedReason(null);
    }
  };

  return (
    <BottomDrawer visible={visible} onClose={onClose} snapPoint={0.88} contentPaddingHorizontal={0}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Melden</Text>
      </View>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            Warum meldest du diesen Beitrag?
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Die Person erfährt nicht, wer gemeldet hat. Ist jemand in unmittelbarer Gefahr, ruf sofort den
            Notruf 112 an.
          </Text>
        </View>

        {REPORT_REASONS.map(({ key, label }) => (
          <Pressable
            key={key}
            onPress={() => handleSelect(key)}
            disabled={isSubmitting}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.reasonRow,
              { borderTopColor: colors.border },
              pressed && { backgroundColor: colors.pressedOverlay },
            ]}
          >
            <Text style={[styles.reasonText, { color: colors.textPrimary }]}>{label}</Text>
            {isSubmitting && selectedReason === key ? (
              <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            )}
          </Pressable>
        ))}
      </ScrollView>
    </BottomDrawer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: 'MonaSans-Bold',
  },
  content: {
    paddingBottom: 16,
  },
  intro: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
    gap: 8,
  },
  title: {
    fontSize: 17,
    fontFamily: 'MonaSans-Bold',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'MonaSans-Regular',
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 60,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  reasonText: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: 'MonaSans-Regular',
  },
});
