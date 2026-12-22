import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { imageFade } from '@/lib/image-fade';
import { chatFont, useChatTokens } from './tokens';

type StackImage = { url: string; width?: number; height?: number };

const CARD_W = 208;
/** Back cards fan out behind the front one: rotation in degrees and a small shift. */
const FAN = [
  { rotate: '-9deg', dx: -18, dy: 6 },
  { rotate: '6deg', dx: 10, dy: 2 },
];

/**
 * Several pictures in one chat message: a small fanned pile with the first picture on top
 * and "N Bilder" below. A tap opens the viewer at the first picture.
 */
export function ImageStack({
  images,
  align,
  onPress,
  onLongPress,
}: {
  images: StackImage[];
  align: 'left' | 'right';
  onPress?: (index: number) => void;
  onLongPress?: () => void;
}) {
  const t = useChatTokens();
  const front = images[0];
  const ratio = front.width && front.height ? front.height / front.width : 3 / 4;
  const h = Math.max(150, Math.min(260, Math.round(CARD_W * ratio)));
  // At most two pictures peek out behind the first one.
  const back = images.slice(1, 3);

  return (
    <View style={align === 'right' ? styles.right : styles.left}>
      <Pressable
        onPress={() => onPress?.(0)}
        onLongPress={onLongPress}
        accessibilityRole="imagebutton"
        accessibilityLabel={`${images.length} Bilder ansehen`}
        style={[styles.pile, { width: CARD_W + 36, height: h + 20 }]}
      >
        {back
          .map((img, i) => ({ img, fan: FAN[i] }))
          .reverse()
          .map(({ img, fan }) => (
            <View
              key={img.url}
              style={[
                styles.card,
                {
                  width: CARD_W,
                  height: h,
                  borderColor: t.background,
                  backgroundColor: t.chipBackground,
                  transform: [{ translateX: fan.dx }, { translateY: fan.dy }, { rotate: fan.rotate }],
                },
              ]}
            >
              <Image source={{ uri: img.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={imageFade(150)} />
            </View>
          ))}
        <View
          style={[
            styles.card,
            { width: CARD_W, height: h, borderColor: t.background, backgroundColor: t.chipBackground },
          ]}
        >
          <Image source={{ uri: front.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={imageFade(150)} />
        </View>
      </Pressable>
      <View style={[styles.label, align === 'right' ? styles.labelRight : null]}>
        <Ionicons name="copy-outline" size={15} color={t.textTertiary} />
        <Text style={[styles.labelText, { color: t.textTertiary }]}>{images.length} Bilder</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  left: { alignSelf: 'flex-start' },
  right: { alignSelf: 'flex-end' },
  pile: { alignItems: 'center', justifyContent: 'center' },
  card: {
    position: 'absolute',
    borderRadius: 20,
    borderWidth: 2,
    overflow: 'hidden',
  },
  label: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, paddingHorizontal: 6 },
  labelRight: { justifyContent: 'flex-end' },
  labelText: { fontFamily: chatFont.regular, fontSize: 14 },
});
