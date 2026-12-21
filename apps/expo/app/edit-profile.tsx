/**
 * Profil bearbeiten: a light-blue hero with the avatar, two illustrated tiles
 * (Konto, Interessen), a list of fields and visibility switches. Every edit
 * happens in its own bottom sheet and saves right there.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, Pressable, ScrollView, StyleSheet, Switch, Text, View,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useActiveWallet, useDisconnect } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useRewards } from '@/context/RewardsContext';
import { useCirclesProfileSync } from '@/hooks/useCirclesProfileSync';
import { supabase } from '@/lib/supabase';
import { compressImageForUpload } from '@/lib/utils/image-compression';
import { Events, track } from '@/lib/analytics';
import { equipRewardByType, fetchRewardsCatalogueByType } from '@/lib/supabase-rewards';
import { refreshProfileAfterEdit } from '@/lib/nostr/publish';
import type { LootboxReward } from '@/lib/supabase-rewards';
import { fontFamily } from '@/constants/theme';
import LogoutDrawer from '@/components/LogoutDrawer';
import BottomDrawer from '@/components/BottomDrawer';
import GlassIconButton from '@/components/GlassIconButton';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';
import FrameCarousel from '@/components/rewards/FrameCarousel';
import BannerSelectionGrid from '@/components/rewards/BannerSelectionGrid';
import TierBadge from '@/components/RoleBadge';
import { AvatarFallback } from '@/components/profile/AvatarFallback';
import { InterestsSheet, PickerSheet, TextFieldSheet } from '@/components/profile/edit/EditSheets';

const ACCOUNT_ART = require('@/assets/illustration/profile-edit/account.png');
const INTERESTS_ART = require('@/assets/illustration/profile-edit/interests.png');

/** Very light blue at the top, fading into the page. */
const HERO = { light: ['#E3EFFB', '#F1F7FD'], dark: ['#10202F', '#0B1520'] } as const;

type Sheet = 'username' | 'bio' | 'neighborhood' | 'interests' | 'frame' | 'banner' | null;

function validateUsername(v: string): string | null {
  if (v.length < 3 || v.length > 30) return 'Zwischen 3 und 30 Zeichen.';
  if (!/^[a-zA-Z0-9_]+$/.test(v)) return 'Nur Buchstaben, Zahlen und Unterstriche.';
  return null;
}

export default function EditProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { user, updateProfile } = useUser();
  const { userRewards, refresh: refreshRewards } = useRewards();
  const wallet = useActiveWallet();
  const { disconnect } = useDisconnect();
  const circles = useCirclesProfileSync();

  const [sheet, setSheet] = useState<Sheet>(null);
  const [uploading, setUploading] = useState(false);
  const [showLogoutDrawer, setShowLogoutDrawer] = useState(false);
  const [circlesError, setCirclesError] = useState<{ visible: boolean; message?: string }>({ visible: false });
  const [frameCatalogue, setFrameCatalogue] = useState<LootboxReward[]>([]);
  const [bannerCatalogue, setBannerCatalogue] = useState<LootboxReward[]>([]);
  // The /user/[username] screen below this one goes stale once the name changes.
  const renamedTo = useRef<string | null>(null);

  const username = user?.username ?? '';
  const bio = user?.bio ?? '';
  const neighborhood = user?.neighborhood ?? '';
  const interests = Array.isArray(user?.interests) ? user!.interests : [];
  const photo = user?.profile_picture_url ?? '';
  const privacy = user?.privacy_settings ?? {};

  const equippedFrameId =
    userRewards.find((r) => r.reward?.type === 'profile_frame' && r.is_equipped)?.id ?? null;
  const equippedBannerId =
    userRewards.find((r) => r.reward?.type === 'profile_banner' && r.is_equipped)?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetchRewardsCatalogueByType('profile_frame'),
      fetchRewardsCatalogueByType('profile_banner'),
    ]).then(([frames, banners]) => {
      if (cancelled) return;
      setFrameCatalogue(frames);
      setBannerCatalogue(banners);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const goBack = useCallback(() => {
    if (renamedTo.current) router.replace(`/user/${renamedTo.current}` as any);
    else router.back();
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!renamedTo.current) return false;
        goBack();
        return true;
      });
      return () => sub.remove();
    }, [goBack]),
  );

  /**
   * Name, bio and photo are the public profile: after a change they go to the
   * Nostr kind 0 (enrolled citizens only) and to Circles (if published there).
   */
  const syncPublicProfile = (next: { name?: string; bio?: string; photo?: string }) => {
    void refreshProfileAfterEdit({
      name: next.name ?? (username || undefined),
      about: (next.bio ?? bio) || undefined,
      picture: (next.photo ?? photo) || undefined,
    });
    void resyncCircles(next);
  };

  /**
   * Keeps the public Circles profile in step when name, bio or photo change
   * (best effort). It runs only after a change to one of those three fields,
   * because on a passkey session every resync is an on-chain op.
   */
  const resyncCircles = async (next: { name?: string; bio?: string; photo?: string }) => {
    if (!circles.published) return;
    try {
      await circles.publish({
        name: next.name ?? (username || user?.display_name || 'Röbel-Bürger:in'),
        description: (next.bio ?? bio) || undefined,
        imageUrl: (next.photo ?? photo) || undefined,
      });
    } catch (e) {
      console.warn('[circles] profile resync failed:', e);
    }
  };

  const saveUsername = async (v: string) => {
    await updateProfile({ username: v });
    track(Events.PROFILE_UPDATED, { changed_username: true });
    renamedTo.current = v;
    syncPublicProfile({ name: v });
  };
  const saveBio = async (v: string) => {
    await updateProfile({ bio: v });
    track(Events.PROFILE_UPDATED, { changed_bio: true });
    syncPublicProfile({ bio: v });
  };
  const saveNeighborhood = async (v: string) => {
    await updateProfile({ neighborhood: v });
    track(Events.PROFILE_UPDATED, { changed_neighborhood: true });
  };
  const saveInterests = async (list: string[]) => {
    await updateProfile({ interests: list });
    track(Events.PROFILE_UPDATED, { changed_interests: true });
  };
  const setVisible = async (field: 'interests' | 'neighborhood', visible: boolean) => {
    try {
      await updateProfile({ privacy_settings: { ...privacy, [field]: visible ? 'public' : 'private' } });
    } catch (e: any) {
      Alert.alert('Fehler', e?.message || 'Die Einstellung konnte nicht gespeichert werden.');
    }
  };

  const handlePickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;

    setUploading(true);
    try {
      // Avatars render at ≤160px — 512px covers retina; keeps files ~40-80 KB
      const compressedUri = await compressImageForUpload(result.assets[0].uri, 512);
      const base64 = await FileSystem.readAsStringAsync(compressedUri, { encoding: FileSystem.EncodingType.Base64 });
      const fileName = `profile-pictures/${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('images')
        .upload(fileName, decode(base64), { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from('images').getPublicUrl(fileName);
      await updateProfile({ profile_picture_url: data.publicUrl });
      track(Events.PROFILE_UPDATED, { changed_profile_picture: true });
      syncPublicProfile({ photo: data.publicUrl });
    } catch (error) {
      console.error('Error uploading image:', error);
      Alert.alert('Fehler', 'Bild konnte nicht hochgeladen werden.');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleCircles = (next: boolean) => {
    if (circles.busy) return;
    if (next) {
      Alert.alert(
        'Öffentlich im Circles-Netzwerk',
        'Dein Name und dein Profilbild werden öffentlich und dauerhaft im Circles-Netzwerk gespeichert (IPFS + Blockchain). Sie sind dann mit deiner Wallet und deinen Zahlungen verknüpft und in Apps wie Metri sichtbar.\n\nMöchtest du fortfahren?',
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Veröffentlichen',
            onPress: async () => {
              try {
                await circles.publish({
                  name: username || user?.display_name || 'Röbel-Bürger:in',
                  description: bio || undefined,
                  imageUrl: photo || undefined,
                });
              } catch (e: any) {
                setCirclesError({ visible: true, message: e?.message });
              }
            },
          },
        ],
      );
    } else {
      Alert.alert(
        'Aus Circles-Netzwerk entfernen',
        'Dein Name und Foto werden aus deinem Circles-Profil entfernt — in anderen Apps erscheinst du dann wieder nur als Adresse. (Bereits kopierte Daten können im Netzwerk fortbestehen.)',
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Entfernen',
            style: 'destructive',
            onPress: async () => {
              try {
                await circles.unpublish();
              } catch (e: any) {
                setCirclesError({ visible: true, message: e?.message });
              }
            },
          },
        ],
      );
    }
  };

  const handleEquip = async (type: 'profile_frame' | 'profile_banner', userRewardId: string | null) => {
    if (!user?.wallet_address) return;
    await equipRewardByType(user.wallet_address, type, userRewardId);
    await refreshRewards();
  };

  const handleLockedTap = () => {
    Alert.alert('Noch gesperrt', 'Öffne Truhen in der Schatzkammer, um diese Belohnung freizuschalten.', [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Zur Schatzkammer', onPress: () => { setSheet(null); router.push('/rewards' as any); } },
    ]);
  };

  const handleLogout = () => {
    if (!wallet) return;
    disconnect(wallet);
    setShowLogoutDrawer(false);
    router.replace('/profile' as any);
  };

  const missing = [!bio, !neighborhood, interests.length === 0].filter(Boolean).length;
  const displayName = username || user?.display_name || 'Dein Profil';
  const hero = isDark ? HERO.dark : HERO.light;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient
          colors={[hero[0], hero[1], colors.background]}
          locations={[0, 0.6, 1]}
          style={[styles.heroBg, { height: insets.top + 380 }]}
          pointerEvents="none"
        />

        {/* Avatar, name, Ortsteil */}
        <View style={[styles.hero, { paddingTop: insets.top + 72 }]}>
          <Pressable
            onPress={handlePickImage}
            disabled={uploading}
            accessibilityRole="button"
            accessibilityLabel="Profilbild ändern"
          >
            <View style={styles.avatar}>
              {photo ? (
                <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <AvatarFallback size={AVATAR} initial={displayName} seed={user?.wallet_address} />
              )}
              {uploading ? (
                <View style={styles.avatarOverlay}>
                  <ActivityIndicator color="#ffffff" />
                </View>
              ) : null}
            </View>
            <View style={[styles.cameraBadge, { backgroundColor: colors.surfaceSecondary, borderColor: colors.background }]}>
              <Feather name="camera" size={17} color={colors.textPrimary} />
            </View>
          </Pressable>

          <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>{displayName}</Text>
          <Pressable
            onPress={() => setSheet('neighborhood')}
            accessibilityRole="button"
            accessibilityLabel="Ortsteil ändern"
            hitSlop={8}
            style={styles.placeRow}
          >
            <Text style={[styles.place, { color: colors.textSecondary }]}>
              {neighborhood ? `${neighborhood}, Röbel/Müritz` : 'Röbel/Müritz'}
            </Text>
            <Text style={[styles.placeAction, { color: colors.primary }]}>Ändern</Text>
          </Pressable>
          <View style={styles.badge}>
            <TierBadge
              tier={user?.tier ?? 'guest'}
              size="medium"
              preferredRole={user?.preferred_role}
              isVerifiedCitizen={user?.is_verified_citizen}
            />
          </View>
        </View>

        <View style={styles.content}>
          {/* Illustrated tiles */}
          <View style={styles.tiles}>
            <Tile label="Konto" art={ACCOUNT_ART} onPress={() => setSheet('username')} />
            <Tile label="Interessen" art={INTERESTS_ART} onPress={() => setSheet('interests')} />
          </View>

          {/* Fields */}
          <View style={styles.groupWrap}>
            {missing > 0 ? (
              <View style={[styles.missingPill, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <View style={[styles.dot, { backgroundColor: MISSING_DOT }]} />
                <Text style={[styles.missingText, { color: colors.textPrimary }]}>
                  {missing === 1 ? '1 fehlt' : `${missing} fehlen`}
                </Text>
              </View>
            ) : null}
            <View style={[styles.group, { borderColor: colors.border }]}>
              <Row icon="book-open" label="Über mich" value={bio} missing={!bio} onPress={() => setSheet('bio')} />
              <Row icon="map-pin" label="Ortsteil" value={neighborhood} missing={!neighborhood} onPress={() => setSheet('neighborhood')} />
              <Row icon="aperture" label="Profil-Rahmen" onPress={() => setSheet('frame')} />
              <Row icon="image" label="Cover-Banner" onPress={() => setSheet('banner')} last />
            </View>
          </View>

          {/* Visibility */}
          <ToggleCard
            label="Interessen im Profil zeigen"
            value={privacy.interests !== 'private'}
            onChange={(v) => setVisible('interests', v)}
            caption="Andere sehen auf deinem Profil, welche Interessen ihr teilt."
          />
          <ToggleCard
            label="Ortsteil im Profil zeigen"
            value={privacy.neighborhood !== 'private'}
            onChange={(v) => setVisible('neighborhood', v)}
            caption="Zeigt, in welchem Teil von Röbel du wohnst. Deine Adresse bleibt immer privat."
          />
          <ToggleCard
            label="In anderen Circles-Apps zeigen"
            value={circles.published === true}
            onChange={handleToggleCircles}
            disabled={circles.published === null}
            busy={circles.busy}
            caption="Zeigt deinen Namen und dein Foto in Apps wie Metri statt nur deiner Adresse. Öffentlich und dauerhaft, du kannst es jederzeit wieder ausschalten."
          />

          <Pressable
            onPress={() => setShowLogoutDrawer(true)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.logout, { borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
          >
            <Text style={[styles.logoutText, { color: colors.error }]}>Abmelden</Text>
          </Pressable>
        </View>
      </ScrollView>

      <GlassIconButton
        onPress={goBack}
        accessibilityLabel="Zurück"
        size={44}
        style={[styles.back, { top: insets.top + 8 }]}
      >
        <ChevronLeftIcon width={22} height={22} color={colors.textPrimary} />
      </GlassIconButton>

      {/* Sheets */}
      <TextFieldSheet
        visible={sheet === 'username'}
        onClose={() => setSheet(null)}
        title="Benutzername"
        intro="So findest und erwähnst du andere, und so finden sie dich."
        initialValue={username}
        placeholder="Benutzername eingeben"
        maxLength={30}
        autoCapitalize="none"
        validate={validateUsername}
        hint="3 bis 30 Zeichen: Buchstaben, Zahlen und Unterstriche."
        onSave={saveUsername}
      />
      <TextFieldSheet
        visible={sheet === 'bio'}
        onClose={() => setSheet(null)}
        title="Über mich"
        intro="Stell dich deinen Nachbarn kurz vor. Ein, zwei Sätze reichen."
        initialValue={bio}
        placeholder="Schreib etwas über dich …"
        maxLength={500}
        multiline
        onSave={saveBio}
      />
      <TextFieldSheet
        visible={sheet === 'neighborhood'}
        onClose={() => setSheet(null)}
        title="Ortsteil"
        intro="In welchem Teil von Röbel wohnst du?"
        initialValue={neighborhood}
        placeholder="z. B. Altstadt"
        maxLength={60}
        onSave={saveNeighborhood}
      />
      <InterestsSheet
        visible={sheet === 'interests'}
        onClose={() => setSheet(null)}
        initial={interests}
        onSave={saveInterests}
      />
      <PickerSheet
        visible={sheet === 'frame'}
        onClose={() => setSheet(null)}
        title="Profil-Rahmen"
        intro="Rahmen schaltest du in der Schatzkammer frei."
      >
        <FrameCarousel
          catalogue={frameCatalogue}
          userRewards={userRewards}
          avatarUri={photo || null}
          equippedUserRewardId={equippedFrameId}
          onSelect={(id) => handleEquip('profile_frame', id)}
          onLockedTap={handleLockedTap}
        />
      </PickerSheet>
      <PickerSheet
        visible={sheet === 'banner'}
        onClose={() => setSheet(null)}
        title="Cover-Banner"
        intro="Das Bild oben auf deinem Profil."
      >
        <BannerSelectionGrid
          catalogue={bannerCatalogue}
          userRewards={userRewards}
          equippedUserRewardId={equippedBannerId}
          onSelect={(id) => handleEquip('profile_banner', id)}
          onLockedTap={handleLockedTap}
        />
      </PickerSheet>

      <LogoutDrawer visible={showLogoutDrawer} onClose={() => setShowLogoutDrawer(false)} onLogout={handleLogout} />

      <BottomDrawer visible={circlesError.visible} onClose={() => setCirclesError({ visible: false })}>
        <View style={styles.errBody}>
          <Text style={[styles.errTitle, { color: colors.textPrimary }]}>Veröffentlichen hat nicht geklappt</Text>
          <Text style={[styles.errText, { color: colors.textSecondary }]}>
            Das kann verschiedene Gründe haben. Probiere bitte Folgendes:
          </Text>
          {[
            'Dein Konto ist evtl. noch nicht bereit. Warte einen Moment und versuche es erneut.',
            'Du musst zuerst bei Röbel Münzen mitmachen (ein registrierter Circles-Avatar), bevor dein Profil sichtbar werden kann.',
            'Setze einen Namen und ein Profilbild, bevor du veröffentlichst.',
            'Bei einer Netzwerkstörung: in ein paar Minuten erneut versuchen.',
          ].map((t) => (
            <Text key={t} style={[styles.errText, { color: colors.textSecondary }]}>• {t}</Text>
          ))}
          {circlesError.message ? (
            <Text style={[styles.errDetail, { color: colors.textTertiary }]} numberOfLines={3}>
              Details: {circlesError.message}
            </Text>
          ) : null}
          <Pressable
            style={({ pressed }) => [styles.errCta, { backgroundColor: colors.textPrimary, opacity: pressed ? 0.85 : 1 }]}
            onPress={() => { setCirclesError({ visible: false }); router.push('/rewards' as any); }}
            accessibilityRole="button"
          >
            <Text style={[styles.errCtaText, { color: colors.background }]}>Zu Röbel Münzen</Text>
          </Pressable>
          <Pressable style={styles.errSecondary} onPress={() => setCirclesError({ visible: false })} accessibilityRole="button">
            <Text style={[styles.errSecondaryText, { color: colors.textSecondary }]}>Verstanden</Text>
          </Pressable>
        </View>
      </BottomDrawer>
    </View>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────

const AVATAR = 112;
const MISSING_DOT = '#E07B39';

function Tile({ label, art, onPress }: { label: string; art: number; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} bearbeiten`}
      style={({ pressed }) => [
        styles.tile,
        { borderColor: colors.border, backgroundColor: pressed ? colors.surfaceSecondary : colors.background },
      ]}
    >
      <Feather name="edit-2" size={17} color={colors.textTertiary} style={styles.tilePencil} />
      <Image source={art} style={styles.tileArt} contentFit="contain" accessible={false} />
      <Text style={[styles.tileLabel, { color: colors.textPrimary }]}>{label}</Text>
    </Pressable>
  );
}

function Row({ icon, label, value, missing, onPress, last }: {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  value?: string;
  missing?: boolean;
  onPress: () => void;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={missing ? `${label}, fehlt noch` : label}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
    >
      <Feather name={icon} size={22} color={colors.textSecondary} />
      <View style={[styles.rowMain, !last && { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
        <View style={styles.rowText}>
          <View style={styles.rowTitleLine}>
            <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{label}</Text>
            {missing ? <View style={[styles.dot, { backgroundColor: MISSING_DOT }]} /> : null}
          </View>
          {value ? (
            <Text style={[styles.rowValue, { color: colors.textSecondary }]} numberOfLines={1}>{value}</Text>
          ) : null}
        </View>
        <Feather name="chevron-right" size={20} color={colors.textTertiary} />
      </View>
    </Pressable>
  );
}

function ToggleCard({ label, value, onChange, caption, disabled, busy }: {
  label: string; value: boolean; onChange: (v: boolean) => void; caption: string; disabled?: boolean; busy?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.toggleWrap}>
      <View style={[styles.toggleCard, { borderColor: colors.border }]}>
        <Text style={[styles.toggleLabel, { color: colors.textPrimary }]}>{label}</Text>
        {busy ? (
          <ActivityIndicator color={colors.textPrimary} style={{ width: 51 }} />
        ) : (
          <Switch
            value={value}
            onValueChange={onChange}
            disabled={disabled}
            trackColor={{ false: colors.switchTrackOff ?? colors.border, true: colors.textPrimary }}
            thumbColor={colors.background}
            ios_backgroundColor={colors.switchTrackOff ?? colors.border}
            accessibilityLabel={label}
          />
        )}
      </View>
      <Text style={[styles.toggleCaption, { color: colors.textSecondary }]}>{caption}</Text>
    </View>
  );
}

// Base64 decode helper for Supabase upload
function decode(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  heroBg: { position: 'absolute', top: 0, left: 0, right: 0 },
  back: { position: 'absolute', left: 16 },
  hero: { alignItems: 'center', paddingHorizontal: 24 },
  avatar: {
    width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  },
  avatarOverlay: {
    ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute', right: -4, bottom: -2, width: 38, height: 38, borderRadius: 19, borderWidth: 3,
    alignItems: 'center', justifyContent: 'center',
  },
  name: { marginTop: 18, fontSize: 30, fontFamily: fontFamily.heading, letterSpacing: -0.6, maxWidth: '100%' },
  placeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 6 },
  place: { fontSize: 17, fontFamily: fontFamily.regular },
  placeAction: { fontSize: 17, fontFamily: fontFamily.semiBold },
  badge: { marginTop: 12 },
  content: { paddingHorizontal: 20, paddingTop: 28, gap: 12 },
  tiles: { flexDirection: 'row', gap: 12 },
  tile: {
    flex: 1, height: 150, borderRadius: 24, borderWidth: 1, borderCurve: 'continuous',
    alignItems: 'center', justifyContent: 'center', gap: 10,
  },
  tilePencil: { position: 'absolute', top: 14, right: 14 },
  tileArt: { width: 60, height: 60 },
  tileLabel: { fontSize: 17, fontFamily: fontFamily.semiBold },
  groupWrap: { marginTop: 22 },
  group: { borderRadius: 24, borderWidth: 1, borderCurve: 'continuous', overflow: 'hidden' },
  missingPill: {
    position: 'absolute', right: 12, top: -16, zIndex: 1, flexDirection: 'row', alignItems: 'center', gap: 8,
    height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1,
  },
  missingText: { fontSize: 14, fontFamily: fontFamily.semiBold },
  dot: { width: 8, height: 8, borderRadius: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 20 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 18, paddingRight: 18, gap: 12 },
  rowText: { flex: 1, gap: 2 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { fontSize: 18, fontFamily: fontFamily.medium },
  rowValue: { fontSize: 14, fontFamily: fontFamily.regular },
  toggleWrap: { marginTop: 12, gap: 10 },
  toggleCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    minHeight: 68, paddingHorizontal: 20, borderRadius: 24, borderWidth: 1, borderCurve: 'continuous',
  },
  toggleLabel: { flex: 1, fontSize: 17, fontFamily: fontFamily.medium },
  toggleCaption: { fontSize: 14, lineHeight: 20, fontFamily: fontFamily.regular, paddingHorizontal: 20 },
  logout: {
    marginTop: 28, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
  },
  logoutText: { fontSize: 16, fontFamily: fontFamily.semiBold },
  errBody: { paddingTop: 8, paddingBottom: 28, gap: 10 },
  errTitle: { fontFamily: fontFamily.semiBold, fontSize: 18 },
  errText: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 20 },
  errDetail: { fontFamily: fontFamily.regular, fontSize: 12, marginTop: 4 },
  errCta: { marginTop: 8, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  errCtaText: { fontFamily: fontFamily.semiBold, fontSize: 15 },
  errSecondary: { height: 44, alignItems: 'center', justifyContent: 'center' },
  errSecondaryText: { fontFamily: fontFamily.medium, fontSize: 14 },
});
