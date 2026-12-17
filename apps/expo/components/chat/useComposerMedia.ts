import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSnackbar } from '@/context/SnackbarContext';
import { useChatSheets } from './ChatSheetsProvider';
import type { ComposerImage } from './Composer';

const MAX_IMAGES = 4;

/** Pictures attached to a chat composer: library, camera and the "open settings" sheet. */
export function useComposerMedia() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useChatSheets();
  const [images, setImages] = useState<ComposerImage[]>([]);

  /** Permission denied → designed sheet with a direct way into the OS settings. */
  const askOpenSettings = useCallback(
    async (title: string, message: string) => {
      const ok = await confirm({ title, message, confirmLabel: 'Einstellungen öffnen', icon: 'settings-outline' });
      if (ok) Linking.openSettings().catch(() => {});
    },
    [confirm]
  );

  const add = (assets: ImagePicker.ImagePickerAsset[]) =>
    setImages((prev) =>
      [...prev, ...assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }))].slice(0, MAX_IMAGES)
    );

  const pickImage = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_IMAGES,
        quality: 0.8,
      });
      if (!res.canceled) add(res.assets);
    } catch {
      showSnackbar({ message: 'Bild konnte nicht geladen werden.' });
    }
  };

  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        askOpenSettings(
          'Kamera-Zugriff erlauben',
          'Um ein Foto aufzunehmen, braucht Mecky Zugriff auf deine Kamera. Du kannst ihn in den Einstellungen erlauben.'
        );
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (!res.canceled) add(res.assets.slice(0, 1));
    } catch {
      showSnackbar({ message: 'Kamera konnte nicht geöffnet werden.' });
    }
  };

  return { images, setImages, pickImage, takePhoto, askOpenSettings };
}
