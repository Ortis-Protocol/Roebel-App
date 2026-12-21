/**
 * Bottom sheets behind the rows and tiles of "Profil bearbeiten". Each sheet
 * edits one thing and saves it on its own button; the page itself has no
 * global save.
 */
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import BottomDrawer from '@/components/BottomDrawer';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';

// ── Shared chrome ──────────────────────────────────────────────────────────

function SheetHeader({ title, intro }: { title: string; intro?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      {intro ? <Text style={[styles.intro, { color: colors.textSecondary }]}>{intro}</Text> : null}
    </View>
  );
}

function SaveButton({ label = 'Speichern', disabled, busy, onPress }: {
  label?: string; disabled?: boolean; busy?: boolean; onPress: () => void;
}) {
  const { colors } = useTheme();
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off }}
      style={({ pressed }) => [
        styles.save,
        { backgroundColor: off ? colors.surfaceSecondary : colors.textPrimary, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.background} />
      ) : (
        <Text style={[styles.saveText, { color: off ? colors.textTertiary : colors.background }]}>{label}</Text>
      )}
    </Pressable>
  );
}

// ── One text field ─────────────────────────────────────────────────────────

export type TextFieldSheetProps = {
  visible: boolean;
  onClose: () => void;
  title: string;
  intro?: string;
  initialValue: string;
  placeholder: string;
  maxLength: number;
  multiline?: boolean;
  /** Shown under the field; also blocks saving while it returns a message. */
  validate?: (value: string) => string | null;
  hint?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words';
  onSave: (value: string) => Promise<void>;
};

export function TextFieldSheet({
  visible, onClose, title, intro, initialValue, placeholder, maxLength, multiline,
  validate, hint, autoCapitalize = 'sentences', onSave,
}: TextFieldSheetProps) {
  const { colors } = useTheme();
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Every opening starts from the saved value.
  const [lastVisible, setLastVisible] = useState(visible);
  if (visible !== lastVisible) {
    setLastVisible(visible);
    if (visible) {
      setValue(initialValue);
      setError(null);
    }
  }

  const trimmed = value.trim();
  const invalid = validate && trimmed ? validate(trimmed) : null;
  const unchanged = trimmed === initialValue.trim();

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(trimmed);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Speichern hat nicht geklappt. Bitte versuche es noch einmal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomDrawer visible={visible} onClose={onClose} keyboardAware>
      <View style={styles.body}>
        <SheetHeader title={title} intro={intro} />
        <View style={[styles.field, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
          <TextInput
            value={value}
            onChangeText={setValue}
            placeholder={placeholder}
            placeholderTextColor={colors.textTertiary}
            maxLength={maxLength}
            multiline={multiline}
            autoFocus
            autoCapitalize={autoCapitalize}
            autoCorrect={autoCapitalize !== 'none'}
            textAlignVertical={multiline ? 'top' : 'center'}
            style={[styles.input, multiline && styles.inputMulti, { color: colors.textPrimary }]}
            accessibilityLabel={title}
          />
          {multiline ? (
            <Text style={[styles.counter, { color: colors.textTertiary }]}>{maxLength - value.length}</Text>
          ) : null}
        </View>
        {invalid || error || hint ? (
          <Text style={[styles.hint, { color: invalid || error ? colors.error : colors.textTertiary }]}>
            {invalid || error || hint}
          </Text>
        ) : null}
        <SaveButton disabled={unchanged || !!invalid} busy={busy} onPress={save} />
      </View>
    </BottomDrawer>
  );
}

// ── Interests ──────────────────────────────────────────────────────────────

const SUGGESTED_INTERESTS = [
  'Wandern', 'Radfahren', 'Segeln', 'Kanu & Kajak', 'Angeln', 'Schwimmen', 'Laufen', 'Fußball', 'Boxen',
  'Yoga', 'Tanzen', 'Musik', 'Chor', 'Konzerte', 'Theater', 'Kunst', 'Fotografie', 'Lesen', 'Geschichte',
  'Natur', 'Gärtnern', 'Kochen', 'Backen', 'Essen & Trinken', 'Handwerk', 'Technik', 'Spieleabende',
  'Ehrenamt', 'Feuerwehr', 'Kirche', 'Familie', 'Hunde', 'Märkte', 'Feste', 'Stadtpolitik', 'Umwelt',
];
const MAX_INTERESTS = 12;

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={selected ? `${label} entfernen` : `${label} hinzufügen`}
      style={({ pressed }) => [
        styles.chip,
        selected
          ? { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary }
          : { borderColor: colors.border },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Feather name={selected ? 'x' : 'plus'} size={15} color={selected ? colors.background : colors.textPrimary} />
      <Text style={[styles.chipText, { color: selected ? colors.background : colors.textPrimary }]}>{label}</Text>
    </Pressable>
  );
}

export function InterestsSheet({ visible, onClose, initial, onSave }: {
  visible: boolean;
  onClose: () => void;
  initial: string[];
  onSave: (interests: string[]) => Promise<void>;
}) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<string[]>(initial);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Every opening starts from the saved list.
  const [lastVisible, setLastVisible] = useState(visible);
  if (visible !== lastVisible) {
    setLastVisible(visible);
    if (visible) {
      setSelected(initial);
      setQuery('');
      setError(null);
    }
  }

  const q = query.trim();
  const matches = useMemo(() => {
    const lower = q.toLowerCase();
    const pool = SUGGESTED_INTERESTS.filter((s) => !selected.includes(s));
    return lower ? pool.filter((s) => s.toLowerCase().includes(lower)) : pool;
  }, [q, selected]);
  const canAddCustom =
    q.length >= 2 &&
    !selected.some((s) => s.toLowerCase() === q.toLowerCase()) &&
    !SUGGESTED_INTERESTS.some((s) => s.toLowerCase() === q.toLowerCase());
  const full = selected.length >= MAX_INTERESTS;

  const toggle = (label: string) => {
    setSelected((cur) =>
      cur.includes(label) ? cur.filter((s) => s !== label) : cur.length >= MAX_INTERESTS ? cur : [...cur, label],
    );
  };
  const addCustom = () => {
    if (!canAddCustom || full) return;
    setSelected((cur) => [...cur, q.slice(0, 32)]);
    setQuery('');
  };

  const unchanged = selected.length === initial.length && selected.every((s, i) => s === initial[i]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(selected);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Speichern hat nicht geklappt. Bitte versuche es noch einmal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomDrawer visible={visible} onClose={onClose} keyboardAware maxSnapPoint={0.9}>
      <View style={styles.body}>
        <SheetHeader
          title="Interessen"
          intro="Was machst du gern? Andere sehen so, was ihr gemeinsam habt. Bis zu 12."
        />

        {selected.length > 0 ? (
          <View style={styles.chips}>
            {selected.map((s) => (
              <Chip key={s} label={s} selected onPress={() => toggle(s)} />
            ))}
          </View>
        ) : null}

        <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surfaceSecondary }]}>
          <Feather name="search" size={18} color={colors.textTertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Interesse suchen oder eingeben"
            placeholderTextColor={colors.textTertiary}
            returnKeyType="done"
            onSubmitEditing={addCustom}
            maxLength={32}
            style={[styles.searchInput, { color: colors.textPrimary }]}
            accessibilityLabel="Interesse suchen"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Suche leeren">
              <Feather name="x" size={18} color={colors.textTertiary} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.chips}>
          {canAddCustom ? (
            <Chip label={`„${q}“ hinzufügen`} selected={false} onPress={addCustom} />
          ) : null}
          {matches.slice(0, q ? 12 : 18).map((s) => (
            <Chip key={s} label={s} selected={false} onPress={() => toggle(s)} />
          ))}
        </View>

        {full || error ? (
          <Text style={[styles.hint, { color: error ? colors.error : colors.textTertiary }]}>
            {error || 'Du hast 12 Interessen gewählt. Entferne eins, um ein neues hinzuzufügen.'}
          </Text>
        ) : null}
        <SaveButton disabled={unchanged} busy={busy} onPress={save} />
      </View>
    </BottomDrawer>
  );
}

// ── Wrapper for the reward pickers (frame, banner) ─────────────────────────

export function PickerSheet({ visible, onClose, title, intro, children }: {
  visible: boolean; onClose: () => void; title: string; intro?: string; children: React.ReactNode;
}) {
  return (
    <BottomDrawer visible={visible} onClose={onClose} contentPaddingHorizontal={0}>
      <View style={[styles.body, { paddingHorizontal: 0 }]}>
        <View style={{ paddingHorizontal: 24 }}>
          <SheetHeader title={title} intro={intro} />
        </View>
        {children}
        <View style={{ height: 12 }} />
      </View>
    </BottomDrawer>
  );
}

const styles = StyleSheet.create({
  body: { paddingTop: 4, paddingBottom: 16, gap: 16 },
  header: { gap: 6 },
  title: { fontSize: 20, fontFamily: fontFamily.heading, letterSpacing: -0.3 },
  intro: { fontSize: 15, lineHeight: 21, fontFamily: fontFamily.regular },
  field: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderCurve: 'continuous' },
  input: { fontSize: 16, fontFamily: fontFamily.regular, paddingHorizontal: 16, paddingVertical: 14, minHeight: 52 },
  inputMulti: { minHeight: 120, paddingTop: 14 },
  counter: { position: 'absolute', right: 14, bottom: 10, fontSize: 13, fontFamily: fontFamily.regular },
  hint: { fontSize: 13, lineHeight: 18, fontFamily: fontFamily.regular, marginTop: -6 },
  save: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontSize: 16, fontFamily: fontFamily.semiBold },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14,
    borderRadius: 19, borderWidth: 1,
  },
  chipText: { fontSize: 15, fontFamily: fontFamily.medium },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: 25,
    borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16,
  },
  searchInput: { flex: 1, fontSize: 16, fontFamily: fontFamily.regular, paddingVertical: 0 },
});
