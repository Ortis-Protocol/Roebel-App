import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import CheckIcon from '@/assets/icons/check.svg';
import { useTheme } from '@/context/ThemeContext';
import { useCreateDealWizard } from '@/context/CreateDealWizardContext';
import { supabase } from '@/lib/supabase';
import ShareToFeedSheet from '@/components/ShareToFeedSheet';
import type { LinkedDealRef } from '@/lib/types/feed';

export default function CreateDealSuccessScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { state } = useCreateDealWizard();

  // Only an active deal is on the Explore page, so only then ask to share it.
  const isLive = state.status === 'active' && !!state.newDealId;
  const [shareSheetOpen, setShareSheetOpen] = useState(isLive);
  const [business, setBusiness] = useState<LinkedDealRef['business']>(null);

  useEffect(() => {
    if (!isLive || !state.businessId) return;
    supabase
      .from('businesses')
      .select('id, name, logo_url')
      .eq('id', state.businessId)
      .maybeSingle()
      .then(({ data }) => setBusiness((data as LinkedDealRef['business']) ?? null));
  }, [isLive, state.businessId]);

  const shareInFeed = () => {
    if (!state.newDealId) return;
    setShareSheetOpen(false);
    const deal: LinkedDealRef = {
      id: state.newDealId,
      title: state.title.trim(),
      deal_type: state.dealType ?? 'special',
      deal_value: state.dealValue.trim() || null,
      image_url: state.imageUrl,
      end_date: state.endDate || null,
      business,
    };
    router.replace({ pathname: '/create', params: { linkedDeal: JSON.stringify(deal) } } as any);
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <View style={styles.container}>
        <View style={[styles.iconWrapper, { backgroundColor: colors.successBackground }]}>
          <CheckIcon width={32} height={32} color={colors.success} />
        </View>

        <Text style={[styles.title, { color: colors.textPrimary }]}>
          Dein Angebot wurde erstellt!
        </Text>

        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Dein Angebot ist jetzt sichtbar. Du kannst es jederzeit in deinem Dashboard bearbeiten.
        </Text>

        <Pressable
          onPress={() => router.replace('/org/ads')}
          style={[styles.primaryButton, { backgroundColor: colors.primary }]}
        >
          <Text style={[styles.primaryButtonText, { color: colors.onPrimary }]}>Zu meinen Anzeigen</Text>
        </Pressable>
        {isLive && (
          <Pressable onPress={shareInFeed} style={styles.secondaryButton} accessibilityRole="button">
            <Text style={[styles.secondaryButtonText, { color: colors.textPrimary }]}>Im Feed teilen</Text>
          </Pressable>
        )}
      </View>

      {isLive && (
        <ShareToFeedSheet
          visible={shareSheetOpen}
          kind="deal"
          itemTitle={state.title}
          imageUrl={state.imageUrl}
          onShare={shareInFeed}
          onClose={() => setShareSheetOpen(false)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  iconWrapper: {
    width: 64,
    height: 64,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 26,
    fontFamily: 'MonaSans-Bold',
    textAlign: 'center',
    marginBottom: 12,
  },
  body: {
    fontSize: 14,
    fontFamily: 'MonaSans-Regular',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 40,
  },
  primaryButton: {
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 40,
  },
  primaryButtonText: {
    fontSize: 14,
    fontFamily: 'MonaSansSemiCondensed-Bold',
  },
  secondaryButton: {
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontFamily: 'MonaSans-SemiBold',
    textDecorationLine: 'underline',
  },
});
