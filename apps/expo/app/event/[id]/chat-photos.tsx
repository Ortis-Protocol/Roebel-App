import { useContentDimensions } from '@/lib/layout/useLayoutClass';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import EventChatSubHeader from '@/components/event-chat/EventChatSubHeader';
import { chatFont, useChatTokens } from '@/components/chat/tokens';
import ImageZoomModal from '@/components/ImageZoomModal';
import { eventChatErrorText, fetchPhotos } from '@/lib/event-chat/api';
import type { EventChatGalleryPhoto } from '@/lib/event-chat/types';
import type { SigningAccount } from '@/lib/signed-request';
import Skeleton from '@/components/ui/Skeleton';

const COLUMNS = 3;
const GAP = 2;

/** Every photo shared in the event chat, newest first. */
export default function EventChatPhotos() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const account = useActiveAccount() as SigningAccount | undefined;
  const t = useChatTokens();
  const { width } = useContentDimensions();
  const [photos, setPhotos] = useState<EventChatGalleryPhoto[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const busy = useRef(false);

  const load = useCallback(
    async (before?: string) => {
      if (!account || busy.current) return;
      busy.current = true;
      try {
        const page = await fetchPhotos(account, id, before);
        setPhotos((p) => (before ? [...p, ...page.photos] : page.photos));
        setNext(page.next_before);
        setError(null);
      } catch (err) {
        setError(eventChatErrorText(err));
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [account, id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const size = (width - GAP * (COLUMNS - 1)) / COLUMNS;
  return (
    <View style={[styles.fill, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <EventChatSubHeader title="Fotos" />
      {loading ? (
        <View style={styles.skeletonGrid} accessibilityLabel="Fotos werden geladen">
          {Array.from({ length: COLUMNS * 4 }, (_, i) => <Skeleton key={i} width={size} height={size} radius={0} />)}
        </View>
      ) : (
        <FlatList
          data={photos}
          numColumns={COLUMNS}
          keyExtractor={(p) => p.path}
          columnWrapperStyle={styles.columns}
          contentContainerStyle={styles.list}
          onEndReached={() => next && void load(next)}
          renderItem={({ item, index }) => (
            <Pressable onPress={() => setZoom(index)} accessibilityRole="imagebutton" accessibilityLabel={`Foto von ${item.name}`}>
              <Image
                source={{ uri: item.url, cacheKey: item.path }}
                style={{ width: size, height: size, backgroundColor: t.skeleton }}
                contentFit="cover"
                recyclingKey={item.path}
              />
            </Pressable>
          )}
          ListEmptyComponent={
            <Text style={[styles.empty, { color: t.textSecondary }]}>
              {error ?? 'Noch keine Fotos. Teile im Chat das erste.'}
            </Text>
          }
        />
      )}
      <ImageZoomModal visible={zoom !== null} images={photos.map((p) => p.url)} initialIndex={zoom ?? 0} onClose={() => setZoom(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  skeletonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  columns: { gap: GAP },
  list: { gap: GAP, paddingBottom: 40 },
  empty: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, textAlign: 'center', marginTop: 48, paddingHorizontal: 32 },
});
