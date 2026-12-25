// Stacked round pictures that stand for an org's group chat: the real people in it (photo, or a
// painted circle with their initial), slightly fanned like a small pile. Without anyone yet, three
// painted circles with a speech bubble in the middle.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { AvatarFallback } from '@/components/profile/AvatarFallback';
import { fetchOrgChatFaces, type OrgChatFace } from '@/lib/event-chat/api';
import { fontFamily } from '@/constants/theme';
import Skeleton from '@/components/ui/Skeleton';

const TILT = [-8, 0, 8];

export function GroupChatStack({ faces, total = 0, size = 40, loading = false }: { faces: OrgChatFace[]; total?: number; size?: number; loading?: boolean }) {
  const { colors } = useTheme();
  const ring = Math.max(2, Math.round(size / 16));
  const overlap = Math.round(size * 0.3);
  if (loading) {
    return (
      <View style={styles.row} accessibilityLabel="Wird geladen">
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ marginLeft: i === 0 ? 0 : -overlap, borderRadius: size / 2, borderWidth: ring, borderColor: colors.background, zIndex: 3 - i }}>
            <Skeleton width={size - ring * 2} height={size - ring * 2} radius={size / 2} />
          </View>
        ))}
      </View>
    );
  }
  const shown = faces.slice(0, 3);
  const more = total - shown.length;
  const slots: (OrgChatFace | null)[] = shown.length ? shown : [null, null, null];

  return (
    <View style={styles.row} accessible={false}>
      {slots.map((f, i) => {
        const middleIcon = !f && i === 1;
        return (
          <View
            key={f?.id ?? `empty-${i}`}
            style={{
              width: size, height: size, borderRadius: size / 2, borderWidth: ring, borderColor: colors.background,
              marginLeft: i === 0 ? 0 : -overlap, zIndex: i === 1 ? 3 : 3 - i, overflow: 'hidden',
              transform: [{ rotate: `${TILT[slots.length === 1 ? 1 : i] ?? 0}deg` }],
              backgroundColor: colors.surface,
            }}
          >
            {f?.avatar_url ? (
              <Image source={{ uri: f.avatar_url }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityIgnoresInvertColors />
            ) : (
              <AvatarFallback size={size - ring * 2} initial={f?.name} seed={f?.id ?? `group-${i}`} />
            )}
            {middleIcon ? (
              <View style={[StyleSheet.absoluteFill, styles.center]}>
                <Feather name="message-circle" size={Math.round(size * 0.42)} color="#00498B" />
              </View>
            ) : null}
          </View>
        );
      })}
      {more > 0 ? (
        <View
          style={[styles.center, {
            height: size, minWidth: size, paddingHorizontal: 6, borderRadius: size / 2, borderWidth: ring,
            borderColor: colors.background, backgroundColor: colors.surface, marginLeft: -overlap, zIndex: 0,
          }]}
        >
          <Text style={[styles.more, { color: colors.textSecondary, fontSize: Math.round(size * 0.3) }]} allowFontScaling={false}>
            +{more}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Loads the faces of an org's group chat (silently; nothing when signed out or not eligible). */
// Faces seen this app start, so the stack appears at once on the next screen.
const seen = new Map<string, { faces: OrgChatFace[]; total: number }>();

export function useOrgChatFaces(orgId: string | null | undefined, enabled = true) {
  const signer = useActiveAccount();
  const known = orgId ? seen.get(orgId) : undefined;
  const [data, setData] = useState<{ faces: OrgChatFace[]; total: number; loading: boolean }>(
    known ? { ...known, loading: false } : { faces: [], total: 0, loading: true },
  );
  useEffect(() => {
    if (!orgId || !signer || !enabled) {
      setData((p) => (p.loading ? { ...p, loading: false } : p));
      return;
    }
    let cancelled = false;
    if (!seen.has(orgId)) setData((p) => (p.loading ? p : { ...p, loading: true }));
    fetchOrgChatFaces(signer, orgId)
      .then((d) => { seen.set(orgId, d); if (!cancelled) setData({ ...d, loading: false }); })
      .catch((err) => {
        console.warn('[org-chat] faces', err instanceof Error ? err.message : err);
        if (!cancelled) setData((p) => ({ ...p, loading: false }));
      });
    return () => { cancelled = true; };
  }, [orgId, signer, enabled]);
  return data;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  more: { fontFamily: fontFamily.semiBold },
});
