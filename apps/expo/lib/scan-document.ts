/**
 * Photo source chooser with the system document scanner (expo-camera, SDK 58+): the phone finds
 * the edges, crops and straightens the page, so posters and receipts arrive sharp instead of
 * tilted. VisionKit on iOS, ML Kit on Android (needs Google Play services). Runs on the device.
 *
 * Phones without a scanner never see the question and go straight to the photo library.
 */
import { Alert, Platform } from 'react-native';
import { CameraView } from 'expo-camera';

export type ImageSourceChoice = 'scan' | 'library' | null;

export function canScanDocuments(): boolean {
  return Platform.OS !== 'web' && CameraView.isDocumentScannerAvailable === true;
}

/** Asks "Scannen" or "Aus Fotos wählen"; null when dismissed. */
export function chooseImageSource(title: string): Promise<ImageSourceChoice> {
  if (!canScanDocuments()) return Promise.resolve('library');
  return new Promise((resolve) => {
    Alert.alert(
      title,
      undefined,
      [
        { text: 'Scannen', onPress: () => resolve('scan') },
        { text: 'Aus Fotos wählen', onPress: () => resolve('library') },
        { text: 'Abbrechen', style: 'cancel', onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

/** Opens the scanner and returns the page images (at most `limit`); empty when cancelled. */
export async function scanDocumentPages(limit = 1): Promise<string[]> {
  const result = await CameraView.scanDocumentAsync({ quality: 0.9 });
  return result?.pages.slice(0, limit) ?? [];
}
