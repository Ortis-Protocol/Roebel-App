import { File } from 'expo-file-system';

/**
 * A local file for `FormData.append`. Since SDK 59 the global `fetch` is Expo's, which rejects
 * React Native's `{ uri, name, type }` ("Unsupported FormDataPart implementation") before anything
 * is sent; it takes objects that hand over their bytes.
 */
export function formFile(uri: string, name: string, type: string): Blob {
  return { name, type, bytes: () => new File(uri).bytes() } as unknown as Blob;
}
