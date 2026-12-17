/**
 * Copy Link Button Component
 *
 * Button to copy verification request deep link to clipboard
 */

import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import PressableScale from '@/components/PressableScale';
import { AnimatedIconSwap, AnimatedLabel } from '@/components/ui/Swap';
import { useTheme } from '@/context/ThemeContext';
import { notify } from '@/lib/toast';

interface CopyLinkButtonProps {
  requestId: number;
  nftType: 'citizen' | 'attester';
}

export default function CopyLinkButton({ requestId, nftType }: CopyLinkButtonProps) {
  const [copied, setCopied] = useState(false);
  const { colors } = useTheme();

  const handleCopy = async () => {
    const url = `https://www.roebel.app/verifizierung/nachweis/${requestId}?contract=${nftType}`;

    await Clipboard.setStringAsync(url);
    setCopied(true);
    notify.success('Link in Zwischenablage kopiert', { duration: 2000 });

    // Reset after 2 seconds
    setTimeout(() => {
      setCopied(false);
    }, 2000);
  };

  return (
    <PressableScale
      style={[styles.button, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
      onPress={handleCopy}
      accessibilityRole="button"
      accessibilityLabel={copied ? 'Kopiert' : 'Link kopieren'}
    >
      <AnimatedIconSwap state={copied ? 'done' : 'copy'}>
        <Ionicons name={copied ? 'checkmark' : 'link-outline'} size={18} color={colors.textPrimary} />
      </AnimatedIconSwap>
      <AnimatedLabel style={[styles.text, { color: colors.textPrimary }]}>
        {copied ? 'Kopiert!' : 'Link kopieren'}
      </AnimatedLabel>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
    gap: 10,
    marginTop: 12,
  },
  text: {
    fontSize: 15,
    fontFamily: 'MonaSans-Medium',
  },
});
