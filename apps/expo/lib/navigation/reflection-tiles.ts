/**
 * Loads and draws the reflection tiles (maths: ./reflection-strip). Pictures are shrunk and hashed
 * natively, off the JS thread and from the cache the cards already filled. Each tile becomes one tiny
 * PNG, so moving the reflection is a plain translation of an image: no canvas, no work per frame.
 */
import { Image } from 'expo-image';
import { skiaAvailable } from '@/lib/card-design/skia-available';
import {
  parseBlurhash,
  reflectionTileCards,
  reflectionTilePixels,
  type HashedImage,
  type ReflectionLayout,
} from './reflection-strip';

/** Hashes are ~200 bytes each; the cap only stops endless growth in a very long session. */
const MAX_HASHES = 400;
const hashes = new Map<string, Promise<HashedImage | null>>();

async function hash(uri: string): Promise<HashedImage | null> {
  const ref = await Image.loadAsync({ uri }, { maxWidth: 64, maxHeight: 64 });
  try {
    const text = await Image.generateBlurhashAsync(ref, [5, 3]);
    return text && ref.height > 0 ? parseBlurhash(text, ref.width / ref.height) : null;
  } finally {
    ref.release();
  }
}

function hashImage(uri: string | null): Promise<HashedImage | null> {
  if (!uri) return Promise.resolve(null);
  let entry = hashes.get(uri);
  if (!entry) {
    if (hashes.size >= MAX_HASHES) hashes.clear();
    entry = hash(uri).catch(() => {
      // Offline or a broken link: the card stays clear now and is tried again next time.
      hashes.delete(uri);
      return null;
    });
    hashes.set(uri, entry);
  }
  return entry;
}

/** Hashes a tile's pictures ahead of time (finger down on the row, before it moves). */
export function warmReflectionTile(tile: number, uris: readonly (string | null)[]): void {
  if (!skiaAvailable()) return;
  const { from, to } = reflectionTileCards(tile, uris.length);
  for (let i = from; i < to; i++) void hashImage(uris[i]);
}

/** One tile as a data URI; null when none of its pictures could be read. */
export async function drawReflectionTile(
  tile: number,
  uris: readonly (string | null)[],
  layout: ReflectionLayout,
): Promise<string | null> {
  if (!skiaAvailable()) return null;
  const { from, to } = reflectionTileCards(tile, uris.length);
  const images: (HashedImage | null)[] = new Array(uris.length).fill(null);
  await Promise.all(
    uris.slice(from, to).map(async (uri, i) => {
      images[from + i] = await hashImage(uri);
    }),
  );
  if (!images.some(Boolean)) return null;

  const { width, height, pixels } = reflectionTilePixels(tile, images, layout);
  const { Skia, ColorType, AlphaType } =
    require('@shopify/react-native-skia') as typeof import('@shopify/react-native-skia');
  const data = Skia.Data.fromBytes(pixels);
  const image = Skia.Image.MakeImage(
    { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    data,
    width * 4,
  );
  const encoded = image ? `data:image/png;base64,${image.encodeToBase64()}` : null;
  image?.dispose();
  data.dispose();
  return encoded;
}
