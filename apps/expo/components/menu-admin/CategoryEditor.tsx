import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, Switch, StyleSheet, Alert } from 'react-native';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import type { MenuCategoryRecord } from '@/lib/types';
import {
  createMenuCategory,
  updateMenuCategory,
  deleteMenuCategory,
} from '@/lib/supabase-menu';

type Props = {
  restaurantId: string;
  category?: MenuCategoryRecord | null;
  onSaved: (cat: MenuCategoryRecord) => void;
  onDeleted?: () => void;
};

export default function CategoryEditor({ restaurantId, category, onSaved, onDeleted }: Props) {
  const { colors } = useTheme();
  const signer = useActiveAccount();
  const [name, setName] = useState(category?.name ?? '');
  const [sortOrder, setSortOrder] = useState(String(category?.sort_order ?? 0));
  const [isActive, setIsActive] = useState(category?.is_active ?? true);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name.trim()) {
      Alert.alert('Name fehlt', 'Bitte gib einen Kategorie-Namen ein.');
      return;
    }
    setSaving(true);
    if (category) {
      const saved = await updateMenuCategory(signer, category.id, {
        name: name.trim(),
        sort_order: Number(sortOrder) || 0,
        is_active: isActive,
      });
      if (!saved) {
        setSaving(false);
        return;
      }
      onSaved({ ...category, name: name.trim(), sort_order: Number(sortOrder) || 0, is_active: isActive });
    } else {
      const created = await createMenuCategory(signer, restaurantId, name.trim());
      if (created) {
        if (!isActive || Number(sortOrder) !== created.sort_order) {
          await updateMenuCategory(signer, created.id, { sort_order: Number(sortOrder) || 0, is_active: isActive });
        }
        onSaved({ ...created, sort_order: Number(sortOrder) || 0, is_active: isActive });
      }
    }
    setSaving(false);
  }

  async function remove() {
    if (!category) return;
    Alert.alert('Kategorie löschen?', 'Alle Gerichte in dieser Kategorie werden ebenfalls gelöscht.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          if (!(await deleteMenuCategory(signer, category.id))) return;
          onDeleted?.();
        },
      },
    ]);
  }

  return (
    <View style={styles.section}>
      <Text style={[styles.label, { color: colors.textPrimary }]}>Name</Text>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="z. B. Pizza"
        placeholderTextColor={colors.textTertiary}
        style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSecondary }]}
      />

      <Text style={[styles.label, { color: colors.textPrimary }]}>Reihenfolge</Text>
      <TextInput
        value={sortOrder}
        onChangeText={setSortOrder}
        placeholder="0"
        keyboardType="number-pad"
        placeholderTextColor={colors.textTertiary}
        style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSecondary }]}
      />

      <View style={styles.switchRow}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>Sichtbar</Text>
        <Switch value={isActive} onValueChange={setIsActive} />
      </View>

      <Pressable
        onPress={save}
        disabled={saving}
        style={[styles.btnPrimary, { backgroundColor: colors.primary, opacity: saving ? 0.5 : 1 }]}
      >
        <Text style={{ color: colors.onPrimary, fontFamily: 'MonaSans-Medium' }}>{saving ? 'Wird gespeichert…' : 'Speichern'}</Text>
      </Pressable>

      {category && (
        <Pressable onPress={remove} style={[styles.btnGhost, { borderColor: colors.error }]}>
          <Text style={{ color: colors.error, fontFamily: 'MonaSans-Medium' }}>Kategorie löschen</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10, paddingVertical: 8 },
  label: { fontSize: 14, fontFamily: 'MonaSans-Medium' },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: 'MonaSans-Regular',
    fontSize: 15,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  btnPrimary: { paddingVertical: 14, borderRadius: 9999, alignItems: 'center', marginTop: 8 },
  btnGhost: { paddingVertical: 12, borderRadius: 9999, alignItems: 'center', borderWidth: 1 },
});
