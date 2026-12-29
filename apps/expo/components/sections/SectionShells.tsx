/**
 * What a main section shows in the first frame after its tab is tapped: the page's skeleton and the
 * bottom bar, nothing that takes time. Keep this file light: no page component, no Skia, no data
 * fetching. Geometry follows the pages (see EntrySkeletons), so nothing moves when they take over.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useActiveAccount } from 'thirdweb/react';
import BottomNavigation, { type TabKey } from '@/components/BottomNavigation';
import ProfileHeader from '@/components/profile/ProfileHeader';
import ConversationRowSkeleton from '@/components/messages/ConversationRowSkeleton';
import { chatFont, chatSize, useChatTokens } from '@/components/chat/tokens';
import { ExploreEntrySkeleton, FeedEntrySkeleton, ProfileEntrySkeleton } from '@/components/skeleton/EntrySkeletons';
import { Bone, TextBone } from '@/components/skeleton/Skeleton';
import { fontFamily } from '@/constants/theme';
import { useAccount } from '@/context/AccountContext';
import { useTheme } from '@/context/ThemeContext';
import { useVerificationContext } from '@/context/VerificationContext';
import { useNavBlurBand } from '@/hooks/useNavBlurBand';
import { credentialKindsFor } from '@/lib/credentials';
import { glassBarFootprint } from '@/lib/glass-tab-geometry';
import { profileHeaderTitle } from '@/lib/profile-header';

type NavProps = Omit<React.ComponentProps<typeof BottomNavigation>, 'activeTab' | 'onTabPress'>;

function Shell({ tab, background, nav, children }: { tab: TabKey; background: string; nav?: NavProps; children: React.ReactNode }) {
  return (
    <View style={[styles.flex, { backgroundColor: background }]}>
      <View
        style={styles.body}
        pointerEvents="none"
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Lädt"
      >
        {children}
      </View>
      <View style={styles.nav} pointerEvents="box-none">
        <BottomNavigation activeTab={tab} glass {...nav} />
      </View>
    </View>
  );
}

/** Austausch: the header's rows (FeedHome appHeader: weather, PostBar, FeedTabBar), then posts. */
export function HomeShell() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const soft = useNavBlurBand() > 0;
  const line = { borderBottomColor: colors.border };
  return (
    <Shell tab="home" background={colors.background} nav={{ softScrim: soft }}>
      <View style={{ paddingTop: insets.top }}>
        <View style={home.header}>
          <Bone width={56} height={28} />
          <View style={home.actions}>
            <Bone width={24} height={24} radius={8} />
            <Bone width={24} height={24} radius={8} />
          </View>
        </View>
        <View style={[home.postBar, line]}>
          <Bone width={36} height={36} radius={18} />
          <Bone height={36} radius={12} style={styles.flex} />
        </View>
        <View style={[home.tabs, line]}>
          {[60, 72, 34, 110].map((width) => (
            <TextBone key={width} textStyle={home.tabLabel} width={width} />
          ))}
        </View>
      </View>
      <FeedEntrySkeleton />
    </Shell>
  );
}

export function ExploreShell() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const soft = useNavBlurBand() > 0;
  return (
    <Shell tab="explore" background={colors.background} nav={{ softScrim: soft }}>
      <View style={{ paddingTop: insets.top }}>
        <ExploreEntrySkeleton />
      </View>
    </Shell>
  );
}

export function ProfileShell() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const connected = !!useActiveAccount();
  const { activeAccount } = useAccount();
  const { hasCitizenNFT, hasAttesterNFT } = useVerificationContext();
  const personal = connected && activeAccount?.account_type !== 'organisation';
  const cards = personal ? credentialKindsFor({ isCitizen: !!hasCitizenNFT, isAttester: !!hasAttesterNFT }).length : 0;
  return (
    <Shell tab="profile" background={colors.backdrop} nav={{ scrimColor: colors.backdrop }}>
      <View style={{ paddingTop: insets.top }}>
        <ProfileHeader title={connected ? profileHeaderTitle(activeAccount) : 'Profil'} />
        <ProfileEntrySkeleton sheetColor={colors.background} cardCount={cards} />
      </View>
    </Shell>
  );
}

/** Chat: title, two round buttons, the filter chips and the conversation rows. */
export function ChatShell() {
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  const connected = !!useActiveAccount();
  return (
    <Shell tab="chat" background={t.background}>
      <View style={[chat.header, { paddingTop: insets.top + 8 }]}>
        <Text style={[chat.title, { color: t.textPrimary }]}>Chat</Text>
        {connected ? (
          <View style={chat.actions}>
            <Bone width={chatSize.control} height={chatSize.control} radius={chatSize.control / 2} />
            <Bone width={chatSize.control} height={chatSize.control} radius={chatSize.control / 2} />
          </View>
        ) : null}
      </View>
      {connected ? (
        <>
          <View style={chat.chips}>
            {[58, 104, 78].map((width) => (
              <Bone key={width} width={width} height={34} radius={17} />
            ))}
          </View>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <ConversationRowSkeleton key={i} />
          ))}
        </>
      ) : null}
    </Shell>
  );
}

/** Suche: question, shortcut tiles and the input field, bottom-aligned like AssistantHome. */
export function SearchShell() {
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  return (
    <Shell tab="search" background={t.background} nav={{ scrim: false }}>
      <View style={[search.page, { paddingBottom: glassBarFootprint(insets.bottom) + 8 }]}>
        <TextBone textStyle={search.title} width="88%" />
        <TextBone textStyle={search.title} width="52%" style={search.titleLine} />
        <View style={search.grid}>
          {[0, 1, 2, 3].map((i) => (
            <Bone key={i} height={56} radius={18} style={search.tile} />
          ))}
        </View>
        <View style={search.questions}>
          {['72%', '64%', '80%'].map((width) => (
            <Bone key={width} width={width as `${number}%`} height={16} />
          ))}
        </View>
        <Bone height={56} radius={28} />
      </View>
    </Shell>
  );
}

export function DashboardShell() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Shell tab="dashboard" background={colors.background}>
      <View style={{ paddingTop: insets.top + 8 }}>
        <View style={dashboard.header}>
          <Text style={[dashboard.title, { color: colors.textPrimary }]}>Dashboard</Text>
          <TextBone textStyle={dashboard.subtitle} width="40%" />
        </View>
        <View style={dashboard.row}>
          {[84, 62, 78, 104].map((width) => (
            <Bone key={width} width={width} height={20} />
          ))}
        </View>
        <View style={dashboard.row}>
          {[66, 72, 74, 80].map((width) => (
            <Bone key={width} width={width} height={34} radius={17} />
          ))}
        </View>
        <View style={dashboard.cards}>
          <Bone height={260} radius={20} />
          <Bone height={240} radius={20} />
        </View>
      </View>
    </Shell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flex: 1, overflow: 'hidden' },
  nav: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});

/** FeedHome `header`, PostBar, FeedTabBar. */
const home = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, height: 60 },
  actions: { flexDirection: 'row', gap: 20, paddingRight: 6 },
  postBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: 'row', justifyContent: 'center', gap: 32, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  tabLabel: { fontSize: 15, fontFamily: fontFamily.regular },
});

/** app/messages/index `header`, `sectionTitle`, `chips`. */
const chat = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  title: { fontSize: 30, fontFamily: chatFont.bold, letterSpacing: -0.6 },
  actions: { flexDirection: 'row', gap: 10 },
  chips: { flexDirection: 'row', gap: 8, paddingHorizontal: 18, paddingVertical: 8, marginTop: 4 },
});

/** AssistantHome `content`, `title`, `grid`, `shortcut`. */
const search = StyleSheet.create({
  page: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 20 },
  title: { fontFamily: chatFont.semiBold, fontSize: 28, lineHeight: 34 },
  titleLine: { marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 24 },
  tile: { flexBasis: '47%', flexGrow: 1 },
  questions: { gap: 30, marginTop: 36, marginBottom: 40 },
});

/** DashboardSection `header`, `title`, `subtitle`. */
const dashboard = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingBottom: 8 },
  title: { fontFamily: fontFamily.heading, fontSize: 34 },
  subtitle: { fontFamily: fontFamily.medium, fontSize: 15, marginTop: 2 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  cards: { gap: 14, paddingHorizontal: 16, paddingTop: 8 },
});
