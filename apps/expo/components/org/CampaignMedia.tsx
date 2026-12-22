// Pictures and video of an Aktion: the editor in the admin wizard (up to 8 pictures + 1 video,
// uploads start right after picking, like posts) and the swipeable gallery on the Aktion page.
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/context/ThemeContext';
import PostVideoPlayer from '@/components/feed/PostVideoPlayer';
import { uploadMediaFile } from '@/lib/upload-media';
import { probeStreamConfigured, uploadVideoToStream } from '@/lib/stream-upload';
import type { CampaignMedia } from '@/lib/org-campaigns';

export const MAX_IMAGES = 8;
const STREAM_MAX_SECONDS = 900;
const LEGACY_MAX_SECONDS = 60;

/** One file in the editor: uploaded (url) or still on its way (progress 0..1, or null = unknown). */
export type MediaSlot = { key: string; type: 'image' | 'video'; uri: string; url: string | null; progress: number | null };
type Update = (fn: (prev: MediaSlot[]) => MediaSlot[]) => void;

export const slotsFromMedia = (media: CampaignMedia[] = []): MediaSlot[] =>
  media.map((m, i) => ({ key: `saved-${i}-${m.url}`, type: m.type, uri: m.url, url: m.url, progress: null }));
export const mediaFromSlots = (slots: MediaSlot[]): CampaignMedia[] =>
  slots.filter((s) => s.url).map((s) => ({ type: s.type, url: s.url! }));
export const isUploading = (slots: MediaSlot[]) => slots.some((s) => !s.url);

export function CampaignMediaEditor({ slots, update, wallet }: { slots: MediaSlot[]; update: Update; wallet: string }) {
  const { colors } = useTheme();
  const images = slots.filter((s) => s.type === 'image').length;
  const hasVideo = slots.some((s) => s.type === 'video');

  const patch = (key: string, p: Partial<MediaSlot> | null) =>
    update((prev) => (p ? prev.map((s) => (s.key === key ? { ...s, ...p } : s)) : prev.filter((s) => s.key !== key)));

  const pick = async (kind: 'images' | 'videos') => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Kein Zugriff', 'Erlaube den Zugriff auf deine Fotos in den Einstellungen.'); return; }
    const useStream = kind === 'videos' ? await probeStreamConfigured() : false;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: [kind],
      quality: 0.8,
      allowsMultipleSelection: kind === 'images',
      selectionLimit: kind === 'images' ? MAX_IMAGES - images : 1,
      orderedSelection: true,
      videoMaxDuration: useStream ? STREAM_MAX_SECONDS : LEGACY_MAX_SECONDS,
    });
    if (result.canceled) return;
    const assets = result.assets.slice(0, kind === 'images' ? MAX_IMAGES - images : 1);
    const added: MediaSlot[] = assets.map((a, i) => ({
      key: `new-${Date.now()}-${i}`, type: kind === 'videos' ? 'video' : 'image', uri: a.uri, url: null,
      progress: kind === 'videos' && useStream ? 0 : null,
    }));
    update((prev) => [...prev, ...added]);
    let failed = 0;
    await Promise.all(assets.map(async (a, i) => {
      const slot = added[i];
      const url = slot.type === 'video'
        ? useStream
          ? await uploadVideoToStream(a.uri, wallet, (f) => patch(slot.key, { progress: f }))
          : await uploadMediaFile(a.uri, wallet, 'video', 'campaigns', a.mimeType || undefined)
        : await uploadMediaFile(a.uri, wallet, 'image', 'campaigns', a.mimeType || undefined);
      if (url) patch(slot.key, { url, progress: null });
      else { failed++; patch(slot.key, null); }
    }));
    if (failed) Alert.alert('Hochladen fehlgeschlagen', failed === 1 ? 'Eine Datei konnte nicht hochgeladen werden.' : `${failed} Dateien konnten nicht hochgeladen werden.`);
  };

  const makeCover = (key: string) => update((prev) => {
    const s = prev.find((x) => x.key === key);
    return s ? [s, ...prev.filter((x) => x.key !== key)] : prev;
  });

  return (
    <View style={styles.editor}>
      <View style={styles.grid}>
        {slots.map((s, i) => (
          <Pressable
            key={s.key}
            onLongPress={() => makeCover(s.key)}
            style={[styles.thumb, { backgroundColor: colors.surface }]}
            accessibilityLabel={s.type === 'video' ? 'Video' : `Bild ${i + 1}`}
          >
            {s.type === 'image'
              ? <Image source={{ uri: s.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              : <View style={[StyleSheet.absoluteFill, styles.videoThumb]}><Text style={styles.videoIcon}>▶</Text></View>}
            {!s.url ? (
              <View style={[StyleSheet.absoluteFill, styles.uploading]}>
                <ActivityIndicator color="#fff" />
                {s.progress !== null ? <Text style={styles.progress}>{`${Math.round(s.progress * 100)} %`}</Text> : null}
              </View>
            ) : null}
            {i === 0 ? <View style={styles.coverTag}><Text style={styles.coverText}>Titelbild</Text></View> : null}
            <Pressable onPress={() => patch(s.key, null)} hitSlop={8} style={styles.remove} accessibilityRole="button" accessibilityLabel="Entfernen">
              <Text style={styles.removeText}>×</Text>
            </Pressable>
          </Pressable>
        ))}
        {images < MAX_IMAGES ? (
          <Pressable onPress={() => void pick('images')} style={[styles.thumb, styles.add, { borderColor: colors.border }]} accessibilityRole="button">
            <Text style={[styles.addPlus, { color: colors.textPrimary }]}>+</Text>
            <Text style={[styles.addText, { color: colors.textSecondary }]}>Bilder</Text>
          </Pressable>
        ) : null}
        {!hasVideo ? (
          <Pressable onPress={() => void pick('videos')} style={[styles.thumb, styles.add, { borderColor: colors.border }]} accessibilityRole="button">
            <Text style={[styles.addPlus, { color: colors.textPrimary }]}>▶</Text>
            <Text style={[styles.addText, { color: colors.textSecondary }]}>Video</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={[styles.hint, { color: colors.textTertiary }]}>
        {`Bis zu ${MAX_IMAGES} Bilder und ein Video. Das erste ist das Titelbild – lange drücken macht ein anderes zum Titelbild.`}
      </Text>
    </View>
  );
}

/** Swipeable pictures and video, with dots. Falls back to `fallback` when there is nothing. */
export function CampaignGallery({ media, fallback }: { media: CampaignMedia[]; fallback?: React.ReactNode }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  if (!media.length) return <>{fallback ?? null}</>;
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  return (
    <View onLayout={onLayout} style={[styles.gallery, { backgroundColor: colors.surface }]}>
      {width ? (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {media.map((m, i) => (
            <View key={`${i}-${m.url}`} style={{ width, height: width * 0.75 }}>
              {m.type === 'image'
                ? <Image source={{ uri: m.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
                : <PostVideoPlayer videoUrl={m.url} fill autoPlay={false} isVisible={index === i} startUnmuted />}
            </View>
          ))}
        </ScrollView>
      ) : <View style={styles.galleryPlaceholder} />}
      {media.length > 1 ? (
        <View style={styles.dots} pointerEvents="none">
          {media.map((_, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: i === index ? '#fff' : 'rgba(255,255,255,0.5)', width: i === index ? 16 : 6 }]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: '31.5%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden' },
  videoThumb: { backgroundColor: '#1C1917', alignItems: 'center', justifyContent: 'center' },
  videoIcon: { color: '#fff', fontSize: 26 },
  uploading: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', gap: 4 },
  progress: { color: '#fff', fontSize: 12, fontFamily: 'MonaSans-SemiBold' },
  coverTag: { position: 'absolute', left: 6, bottom: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  coverText: { color: '#fff', fontSize: 11, fontFamily: 'MonaSans-SemiBold' },
  remove: { position: 'absolute', right: 6, top: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  removeText: { color: '#fff', fontSize: 16, lineHeight: 18, fontFamily: 'MonaSans-SemiBold' },
  add: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 2 },
  addPlus: { fontSize: 24, fontFamily: 'MonaSans-Regular' },
  addText: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  hint: { fontSize: 12, lineHeight: 17, fontFamily: 'MonaSans-Regular' },
  gallery: { borderRadius: 20, overflow: 'hidden' },
  galleryPlaceholder: { aspectRatio: 4 / 3 },
  dots: { position: 'absolute', bottom: 10, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { height: 6, borderRadius: 3 },
});
