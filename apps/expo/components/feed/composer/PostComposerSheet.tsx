import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import BottomDrawer from '@/components/BottomDrawer';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useAccount } from '@/context/AccountContext';
import { useActiveProfileImage } from '@/hooks/useActiveProfileImage';
import { usePostingPermission } from '@/hooks/usePostingPermission';
import { useCreatePost, MAX_MEDIA, type CreatePostDraft } from '@/context/CreatePostContext';
import {
  cancelScheduledPost,
  listScheduledPosts,
  type ScheduledPostRecord,
} from '@/lib/supabase-posts';
import { POST_CATEGORY_LABELS, REPLY_AUDIENCE_LABELS } from '@/lib/types/feed';
import type { FeedType, PostCategory, ReplyAudience } from '@/lib/types/feed';
import type { PostMediaItem } from '@/lib/utils/post-media';
import { isOrgAccount } from '@/lib/types';
import { getTreasuryEuro } from '@/lib/roebel-taler';
import { attesterSafeGnosisAddress } from '@/constants/gnosis';
import PostLinkedEventCard from '@/components/feed/PostLinkedEventCard';
import PostLinkedMarketplaceCard from '@/components/feed/PostLinkedMarketplaceCard';
import PostLinkedDealCard from '@/components/feed/PostLinkedDealCard';
import PostLinkedMiniAppCard from '@/components/feed/PostLinkedMiniAppCard';
import QuotedPostPreview from '@/components/feed/QuotedPostPreview';
import StadtkasseSnapshotCard from '@/components/feed/StadtkasseSnapshotCard';
import AtMentionSheet from '@/components/feed/AtMentionSheet';
import PostMedia from '@/components/feed/PostMedia';
import PostingGate from '@/components/feed/PostingGate';
import NamePromptSheet from '@/components/feed/NamePromptSheet';
import ImageZoomModal from '@/components/ImageZoomModal';
import StickerEmojiPicker from '@/components/pickers/StickerEmojiPicker';
import UserAvatarWithFrame from '@/components/UserAvatarWithFrame';
import { usePostPlace } from '@/hooks/usePostPlace';
import { GUEST_POSTS_PER_DAY } from '@/lib/guest-posts';
import { defaultScheduleDate, formatScheduleTime, minScheduleDate } from './schedule-format';

import ImageIcon from '@/assets/icons/image-01.svg';
import VideoIcon from '@/assets/icons/video-01.svg';
import EmojiIcon from '@/assets/icons/emoji.svg';
import AtIcon from '@/assets/icons/at-sign.svg';
import CommunityIcon from '@/assets/icons/community.svg';

export type ComposerView = 'compose' | 'options' | 'schedule' | 'scheduled';

type Props = {
  visible: boolean;
  initialView: ComposerView;
  onClose: () => void;
  /** Hands the finished draft to the background posting job; the sheet closes. */
  onSubmit: (draft: CreatePostDraft, mediaItems: PostMediaItem[]) => void;
};

const MAX_CONTENT_LENGTH = 500;
const MAX_POLL_OPTIONS = 4;
const PAD = 16;
/** Avatar column: text and attachments line up right of it. */
const INDENT = PAD + 40 + 12;

const FEED_TYPE_LABELS: Record<FeedType, string> = {
  main: 'Für Alle',
  rathaus: 'Stadt',
  app: 'App',
};

const CATEGORIES: PostCategory[] = [
  'generell',
  'frage',
  'empfehlungen',
  'verloren_gefunden',
  'hilfe_gebraucht',
  'im_angebot',
];

const REPLY_AUDIENCES: ReplyAudience[] = ['everyone', 'followers', 'following'];

const GUIDELINES = [
  'Sei respektvoll und freundlich zu deinen Nachbarn',
  'Keine Beleidigungen, Hassrede oder Diskriminierung',
  'Teile nur wahrheitsgemäße Informationen',
  'Keine Werbung oder Spam ohne Genehmigung',
  'Respektiere die Privatsphäre anderer',
  'Keine illegalen oder gefährlichen Inhalte',
  'Dein Beitrag wird Teil des öffentlichen Datenbestands',
];

/**
 * The post composer as a bottom sheet over the current screen: writing,
 * post options, scheduling and the list of scheduled posts are views of the
 * same sheet. "Posten" closes it and the root snackbar shows the progress.
 */
export default function PostComposerSheet({ visible, initialView, onClose, onSubmit }: Props) {
  return (
    <BottomDrawer
      visible={visible}
      onClose={onClose}
      snapPoint={0.92}
      keyboardAware
      fitKeyboard
      contentPaddingHorizontal={0}
    >
      <ComposerBody initialView={initialView} onClose={onClose} onSubmit={onSubmit} />
    </BottomDrawer>
  );
}

function ComposerBody({ initialView, onClose, onSubmit }: Omit<Props, 'visible'>) {
  const [view, setView] = useState<ComposerView>(initialView);
  // Options and scheduling are full-height views without a text field.
  const go = (next: ComposerView) => {
    if (next !== 'compose') Keyboard.dismiss();
    setView(next);
  };

  if (view === 'options') return <OptionsView onBack={() => go('compose')} />;
  if (view === 'schedule') return <ScheduleView onBack={() => go('compose')} />;
  if (view === 'scheduled') return <ScheduledListView onBack={() => go('compose')} />;
  return <ComposeView go={go} onClose={onClose} onSubmit={onSubmit} />;
}

// ─── Shared pieces ──────────────────────────────────────────

function SheetHeader({
  title,
  left,
  right,
}: {
  title: string;
  left: React.ReactNode;
  right?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.header, { borderBottomColor: colors.border }]}>
      <View style={styles.headerSide}>{left}</View>
      <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>
        {title}
      </Text>
      <View style={[styles.headerSide, styles.headerSideRight]}>{right}</View>
    </View>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel="Zurück">
      <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
    </Pressable>
  );
}

function RemoveButton({ onPress, label }: { onPress: () => void; label: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={[styles.removeBtn, { backgroundColor: colors.sheet, borderColor: colors.border }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name="close" size={14} color={colors.textSecondary} />
    </Pressable>
  );
}

/** Grouped list of radio rows, as in the reference "Who can reply" card. */
function RadioGroup<T extends string>({
  options,
  value,
  onChange,
  labels,
}: {
  options: T[];
  value: T;
  onChange: (next: T) => void;
  labels: Record<T, string>;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.group, { backgroundColor: colors.surface }]}>
      {options.map((opt, i) => {
        const selected = opt === value;
        return (
          <Pressable
            key={opt}
            onPress={() => onChange(opt)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            style={[
              styles.groupRow,
              i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
            ]}
          >
            <Text style={[styles.groupRowText, { color: colors.textPrimary }]}>{labels[opt]}</Text>
            <View
              style={[
                styles.radio,
                { borderColor: selected ? colors.textPrimary : colors.disabled },
              ]}
            >
              {selected && <View style={[styles.radioDot, { backgroundColor: colors.textPrimary }]} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// ─── Compose ────────────────────────────────────────────────

function ComposeView({
  go,
  onClose,
  onSubmit,
}: {
  go: (view: ComposerView) => void;
  onClose: () => void;
  onSubmit: Props['onSubmit'];
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const { user, isCitizen, updateProfile } = useUser();
  const { activeAccount } = useAccount();
  const walletAddress = user?.wallet_address || '';
  const activeProfileImage = useActiveProfileImage();
  const draft = useCreatePost();
  const { guestPlace } = usePostPlace(draft);
  const mediaFull = draft.media.length >= MAX_MEDIA;
  // Keys of uploaded slots, index-aligned with draft.mediaItems.
  const uploadedMediaKeys = draft.media.filter((m) => !!m.url).map((m) => m.key);
  // Citizens (on-chain NFT may outpace the DB flag) and org accounts (always
  // citizen-owned) bypass the tourist gate entirely.
  const bypassGate = isCitizen || isOrgAccount(activeAccount);
  const { status: postingStatus, refresh: refreshPosting } = usePostingPermission({
    bypass: bypassGate,
  });
  const postingAllowed = postingStatus.kind === 'allowed' || postingStatus.kind === 'unknown_user';

  const [showPicker, setShowPicker] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [atMenuVisible, setAtMenuVisible] = useState(false);
  const [loadingStadtkasse, setLoadingStadtkasse] = useState(false);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  // Just-in-time name gate. Posts show the author's public profile name; for a
  // personal account with no name yet we prompt before letting the post through.
  const [nameSheetVisible, setNameSheetVisible] = useState(false);
  const [savingName, setSavingName] = useState(false);

  // Non-citizens can only post to 'main'.
  useEffect(() => {
    if (!isCitizen && draft.feedType !== 'main') draft.setFeedType('main');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCitizen, draft.feedType]);

  const hasLinkedItem =
    !!draft.linkedEventId || !!draft.linkedMarketplaceId || !!draft.linkedMiniAppId || !!draft.linkedDealId;
  const validPollOptions = draft.pollOptions.filter((o) => o.trim().length > 0);
  const hasText = draft.content.trim().length > 0;
  const hasSomething =
    hasText || hasLinkedItem || !!draft.stadtkasseSnapshot || !!draft.quotedPostId || !!draft.sticker;
  const pollReady = !draft.isPoll || (hasText && validPollOptions.length >= 2);
  const canPost = postingAllowed && hasSomething && pollReady && !draft.isUploading;
  const isDirty = hasText || draft.media.length > 0 || !!draft.stadtkasseSnapshot || draft.isPoll;

  const handleCancel = () => {
    if (!isDirty) {
      draft.reset();
      onClose();
      return;
    }
    Alert.alert('Verwerfen?', 'Dein Beitrag wird nicht gespeichert.', [
      { text: 'Weiter schreiben', style: 'cancel' },
      {
        text: 'Verwerfen',
        style: 'destructive',
        onPress: () => {
          draft.reset();
          onClose();
        },
      },
    ]);
  };

  // "@" menu → attach a frozen snapshot of the Stadtkasse (or remove it if one is
  // already attached). The euro figure is read on-chain once, here, then frozen.
  const handleSelectStadtkasse = async () => {
    if (draft.stadtkasseSnapshot) {
      draft.setStadtkasseSnapshot(null);
      setAtMenuVisible(false);
      return;
    }
    try {
      setLoadingStadtkasse(true);
      const euro = await getTreasuryEuro(attesterSafeGnosisAddress);
      draft.setStadtkasseSnapshot({ euro, captured_at: new Date().toISOString() });
      setAtMenuVisible(false);
    } catch (err) {
      console.error('Failed to load Stadtkasse:', err);
      Alert.alert('Fehler', 'Stadtkasse konnte nicht geladen werden. Bitte versuche es erneut.');
    } finally {
      setLoadingStadtkasse(false);
    }
  };

  // Personal accounts surface the post author as their profile username; an org
  // account always posts under the org's name, so it skips the gate.
  const needsName = !isOrgAccount(activeAccount) && !(user?.username && user.username.trim());

  const submit = () => {
    if (draft.scheduledAt && draft.scheduledAt.getTime() < Date.now() + 60_000) {
      Alert.alert('Zeitpunkt vorbei', 'Wähle einen Zeitpunkt in der Zukunft.');
      go('schedule');
      return;
    }
    Keyboard.dismiss();
    onSubmit(draft.draftState, draft.mediaItems);
  };

  const handlePost = () => {
    if (!canPost) return;
    if (needsName) {
      setNameSheetVisible(true);
      return;
    }
    submit();
  };

  // Save the public profile name, refresh the user context, then continue.
  const handleNameSubmit = async (name: string) => {
    try {
      setSavingName(true);
      await updateProfile({ username: name });
      setNameSheetVisible(false);
      submit();
    } catch (err) {
      console.error('Failed to save name:', err);
      setNameSheetVisible(false);
      Alert.alert('Fehler', 'Dein Name konnte nicht gespeichert werden. Bitte versuche es erneut.');
    } finally {
      setSavingName(false);
    }
  };

  const togglePoll = () => {
    if (draft.isPoll) {
      draft.setIsPoll(false);
      draft.setPollOptions(['', '']);
    } else {
      draft.setIsPoll(true);
    }
  };

  const updatePollOption = (index: number, value: string) => {
    const next = [...draft.pollOptions];
    next[index] = value;
    draft.setPollOptions(next);
  };

  // Listings and events have their own flows; they come back with the item attached.
  const leaveTo = (route: string) => {
    onClose();
    router.push(route as any);
  };

  const iconColor = colors.textSecondary;
  const charsLeft = MAX_CONTENT_LENGTH - draft.content.length;

  return (
    <View style={styles.flex}>
      <SheetHeader
        title="Neuer Beitrag"
        left={
          <Pressable onPress={handleCancel} hitSlop={10} accessibilityRole="button">
            <Text style={[styles.headerAction, { color: colors.textPrimary }]}>Abbrechen</Text>
          </Pressable>
        }
        right={
          <Pressable
            onPress={() => go('scheduled')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Geplante Beiträge"
          >
            <Ionicons name="file-tray-full-outline" size={24} color={colors.textPrimary} />
          </Pressable>
        }
      />

      {/* Posting permission gate — short-circuits to GPS/age/rate-limit UI
          when the wallet doesn't meet the tourist-tier requirements. */}
      <PostingGate status={postingStatus} refresh={refreshPosting}>
        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
        >
          {draft.scheduledAt && (
            <Pressable
              onPress={() => go('schedule')}
              style={[styles.scheduleBanner, { backgroundColor: colors.surface }]}
              accessibilityRole="button"
              accessibilityLabel="Zeitpunkt ändern"
            >
              <Ionicons name="time-outline" size={18} color={colors.textSecondary} />
              <Text style={[styles.scheduleBannerText, { color: colors.textSecondary }]}>
                Wird {formatScheduleTime(draft.scheduledAt)} gepostet
              </Text>
              <Pressable
                onPress={() => draft.setScheduledAt(null)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Planung entfernen"
              >
                <Ionicons name="close" size={18} color={colors.textSecondary} />
              </Pressable>
            </Pressable>
          )}

          <View style={styles.authorRow}>
            <UserAvatarWithFrame
              size={40}
              uri={activeProfileImage.url}
              fallbackInitial={activeProfileImage.fallbackInitial}
              disabled={activeProfileImage.isOrg}
            />
            <View style={styles.authorText}>
              <Pressable
                onPress={() => go('options')}
                style={styles.authorLine}
                accessibilityRole="button"
                accessibilityLabel={`Sichtbar in ${FEED_TYPE_LABELS[draft.feedType]}${guestPlace ? `, ${guestPlace.name}` : ''}, ändern`}
              >
                <Text style={[styles.authorName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {activeProfileImage.displayName}
                </Text>
                <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                <Text style={[styles.authorFeed, { color: colors.textTertiary }]} numberOfLines={1}>
                  {FEED_TYPE_LABELS[draft.feedType]}
                  {guestPlace ? ` · ${guestPlace.name}` : ''}
                  {draft.feedType === 'main' && draft.category !== 'generell'
                    ? ` · ${POST_CATEGORY_LABELS[draft.category]}`
                    : ''}
                </Text>
              </Pressable>
              <TextInput
                style={[styles.textInput, { color: colors.textPrimary }]}
                placeholder={
                  draft.isPoll
                    ? 'Stelle eine Frage …'
                    : hasLinkedItem || draft.quotedPostId
                      ? 'Schreib etwas dazu …'
                      : 'Was gibt’s Neues?'
                }
                placeholderTextColor={colors.textTertiary}
                multiline
                maxLength={MAX_CONTENT_LENGTH}
                value={draft.content}
                onChangeText={draft.setContent}
                autoFocus
                scrollEnabled={false}
              />
            </View>
          </View>

          {charsLeft <= 50 && (
            <Text
              style={[styles.charCount, { color: charsLeft <= 20 ? colors.error : colors.textTertiary }]}
            >
              {charsLeft}
            </Text>
          )}

          {draft.isPoll && (
            <View style={styles.attachment}>
              {draft.pollOptions.map((option, i) => (
                <View key={i} style={styles.pollRow}>
                  <TextInput
                    style={[
                      styles.pollInput,
                      { color: colors.textPrimary, borderColor: colors.border },
                    ]}
                    placeholder={`Option ${i + 1}`}
                    placeholderTextColor={colors.textTertiary}
                    value={option}
                    onChangeText={(val) => updatePollOption(i, val)}
                    maxLength={60}
                  />
                  {draft.pollOptions.length > 2 && (
                    <Pressable
                      onPress={() => draft.setPollOptions(draft.pollOptions.filter((_, j) => j !== i))}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Option ${i + 1} entfernen`}
                    >
                      <Ionicons name="close" size={20} color={colors.textTertiary} />
                    </Pressable>
                  )}
                </View>
              ))}
              <View style={styles.pollFooter}>
                {draft.pollOptions.length < MAX_POLL_OPTIONS ? (
                  <Pressable
                    onPress={() => draft.setPollOptions([...draft.pollOptions, ''])}
                    hitSlop={8}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.pollLink, { color: colors.textPrimary }]}>Option hinzufügen</Text>
                  </Pressable>
                ) : (
                  <View />
                )}
                <Pressable
                  onPress={() => draft.setPollType(draft.pollType === 'single' ? 'multi' : 'single')}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={[styles.pollLink, { color: colors.textSecondary }]}>
                    {draft.pollType === 'single' ? 'Eine Antwort' : 'Mehrere Antworten'}
                  </Text>
                </Pressable>
              </View>
              <Pressable onPress={togglePoll} hitSlop={8} accessibilityRole="button">
                <Text style={[styles.pollLink, { color: colors.textSecondary }]}>Umfrage entfernen</Text>
              </Pressable>
            </View>
          )}

          {draft.quotedPostId && (
            <View style={styles.attachment}>
              <QuotedPostPreview post={draft.quotedPostData} />
            </View>
          )}

          {draft.stadtkasseSnapshot && (
            <View style={styles.attachment}>
              <StadtkasseSnapshotCard
                euro={draft.stadtkasseSnapshot.euro}
                onRemove={() => draft.setStadtkasseSnapshot(null)}
              />
            </View>
          )}

          {hasLinkedItem && (
            <View style={styles.attachment}>
              {draft.linkedEventData && <PostLinkedEventCard event={draft.linkedEventData} />}
              {draft.linkedMarketplaceData && (
                <PostLinkedMarketplaceCard listing={draft.linkedMarketplaceData} />
              )}
              {draft.linkedDealData && <PostLinkedDealCard deal={draft.linkedDealData} />}
              {draft.linkedMiniAppData && <PostLinkedMiniAppCard miniApp={draft.linkedMiniAppData} />}
              <View style={styles.attachmentRemove}>
                <RemoveButton onPress={draft.clearLinkedItem} label="Anhang entfernen" />
              </View>
            </View>
          )}

          {/* Media preview — images + videos, slider once mixed or > 4. */}
          {draft.media.length > 0 && (
            <View style={styles.attachment}>
              <PostMedia
                items={draft.mediaItems}
                pending={draft.media
                  .filter((m) => !m.url)
                  .map((m) => ({
                    key: m.key,
                    type: m.type,
                    label:
                      m.type !== 'video'
                        ? undefined
                        : m.progress == null
                          ? 'Wird hochgeladen…'
                          : m.progress >= 1
                            ? 'Wird verarbeitet…'
                            : `${Math.round(m.progress * 100)} %`,
                  }))}
                autoPlay
                startUnmuted
                onPressImage={setZoomImageUrl}
                bleedLeft={INDENT}
                bleedRight={PAD}
                renderOverlay={(i) => {
                  const key = uploadedMediaKeys[i];
                  if (!key) return null;
                  return (
                    // Top-left: a video slide's mute button owns the top-right corner.
                    <View style={styles.mediaRemove}>
                      <RemoveButton
                        onPress={() => draft.removeMedia(key)}
                        label={draft.mediaItems[i]?.type === 'video' ? 'Video entfernen' : 'Bild entfernen'}
                      />
                    </View>
                  );
                }}
              />
            </View>
          )}

          {draft.sticker && (
            <View style={[styles.attachment, styles.stickerRow]}>
              <Image
                source={{ uri: draft.sticker.asset_url }}
                style={styles.stickerPreview}
                contentFit="contain"
              />
              <RemoveButton onPress={() => draft.setSticker(null)} label="Sticker entfernen" />
            </View>
          )}

          {/* Attach row, right under the text like the reference */}
          <View style={styles.toolRow}>
            <Pressable
              style={styles.toolBtn}
              onPress={() => draft.addMedia(walletAddress, ['images'])}
              disabled={mediaFull}
              accessibilityRole="button"
              accessibilityLabel="Bilder anhängen"
            >
              <ImageIcon width={24} height={24} color={mediaFull ? colors.disabled : iconColor} />
            </Pressable>
            <Pressable
              style={styles.toolBtn}
              onPress={() => draft.addMedia(walletAddress, ['videos'])}
              disabled={mediaFull}
              accessibilityRole="button"
              accessibilityLabel="Videos anhängen"
            >
              <VideoIcon width={24} height={24} color={mediaFull ? colors.disabled : iconColor} />
            </Pressable>
            <Pressable
              style={styles.toolBtn}
              onPress={() => {
                Keyboard.dismiss();
                setShowPicker((p) => !p);
              }}
              accessibilityRole="button"
              accessibilityLabel="Emoji oder Sticker"
            >
              <EmojiIcon width={24} height={24} color={iconColor} />
            </Pressable>
            <Pressable
              style={styles.toolBtn}
              onPress={() => {
                Keyboard.dismiss();
                setAtMenuVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Stadtkasse anhängen"
            >
              <AtIcon
                width={24}
                height={24}
                color={draft.stadtkasseSnapshot ? colors.textPrimary : iconColor}
              />
            </Pressable>
            {!hasLinkedItem && !draft.quotedPostId && (
              <Pressable
                style={styles.toolBtn}
                onPress={togglePoll}
                accessibilityRole="button"
                accessibilityLabel={draft.isPoll ? 'Umfrage entfernen' : 'Umfrage hinzufügen'}
              >
                <CommunityIcon
                  width={24}
                  height={24}
                  color={draft.isPoll ? colors.textPrimary : iconColor}
                />
              </Pressable>
            )}
            {!hasLinkedItem && !draft.quotedPostId && (
              <Pressable
                style={styles.toolBtn}
                onPress={() => setShowMore((m) => !m)}
                accessibilityRole="button"
                accessibilityLabel="Mehr"
                accessibilityState={{ expanded: showMore }}
              >
                <Ionicons name="ellipsis-horizontal-circle-outline" size={26} color={iconColor} />
              </Pressable>
            )}
          </View>

          {showMore && !hasLinkedItem && !draft.quotedPostId && (
            <View style={styles.moreList}>
              <Pressable style={styles.moreRow} onPress={() => leaveTo('/create-listing')}>
                <Text style={[styles.moreText, { color: colors.textPrimary }]}>
                  Etwas verkaufen oder verschenken
                </Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
              </Pressable>
              <Pressable style={styles.moreRow} onPress={() => leaveTo('/ai-submit')}>
                <Text style={[styles.moreText, { color: colors.textPrimary }]}>
                  Veranstaltung erstellen
                </Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
              </Pressable>
            </View>
          )}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Pressable
            onPress={() => go('options')}
            style={styles.footerOptions}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Ionicons name="options-outline" size={22} color={colors.textSecondary} />
            <Text style={[styles.footerOptionsText, { color: colors.textSecondary }]} numberOfLines={1}>
              {draft.replyAudience === 'everyone' ? 'Optionen' : REPLY_AUDIENCE_LABELS[draft.replyAudience]}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => go('schedule')}
            style={[styles.scheduleBtn, { borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel="Beitrag planen"
          >
            <Ionicons name="time-outline" size={22} color={colors.textPrimary} />
          </Pressable>
          <Pressable
            onPress={handlePost}
            disabled={!canPost}
            style={[styles.postBtn, { backgroundColor: canPost ? colors.primary : colors.disabled }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canPost }}
          >
            {draft.isUploading ? (
              <ActivityIndicator size="small" color={colors.disabledText} />
            ) : (
              <Text style={[styles.postBtnText, { color: canPost ? colors.onPrimary : colors.disabledText }]}>
                {draft.scheduledAt ? 'Planen' : 'Posten'}
              </Text>
            )}
          </Pressable>
        </View>
      </PostingGate>

      {showPicker && (
        <StickerEmojiPicker
          onPickEmoji={(emoji) => {
            draft.setContent((draft.content + emoji).slice(0, MAX_CONTENT_LENGTH));
            setShowPicker(false);
          }}
          onPickSticker={(reward) => {
            draft.setSticker(reward);
            setShowPicker(false);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}

      <AtMentionSheet
        visible={atMenuVisible}
        attached={!!draft.stadtkasseSnapshot}
        loading={loadingStadtkasse}
        onSelectStadtkasse={handleSelectStadtkasse}
        onClose={() => setAtMenuVisible(false)}
      />

      <ImageZoomModal
        visible={!!zoomImageUrl}
        imageUrl={zoomImageUrl ?? ''}
        images={draft.images}
        onClose={() => setZoomImageUrl(null)}
      />

      <NamePromptSheet
        visible={nameSheetVisible}
        onClose={() => !savingName && setNameSheetVisible(false)}
        onSubmit={handleNameSubmit}
        saving={savingName}
      />
    </View>
  );
}

// ─── Options ────────────────────────────────────────────────

function OptionsView({ onBack }: { onBack: () => void }) {
  const { colors } = useTheme();
  const { isCitizen } = useUser();
  const draft = useCreatePost();
  // Quotes always land in "Für Alle"; non-citizens only post there.
  const canPickFeed = isCitizen && !draft.quotedPostId;
  const { options: places, home, guestPlace } = usePostPlace(draft);

  return (
    <View style={styles.flex}>
      <SheetHeader title="Optionen" left={<BackButton onPress={onBack} />} />
      <ScrollView style={styles.flex} contentContainerStyle={styles.optionsContent}>
        <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Wer kann antworten</Text>
        <RadioGroup
          options={REPLY_AUDIENCES}
          value={draft.replyAudience}
          onChange={draft.setReplyAudience}
          labels={REPLY_AUDIENCE_LABELS}
        />

        {canPickFeed && (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Erscheint in</Text>
            <RadioGroup
              options={Object.keys(FEED_TYPE_LABELS) as FeedType[]}
              value={draft.feedType}
              onChange={draft.setFeedType}
              labels={FEED_TYPE_LABELS}
            />
          </>
        )}

        {draft.feedType === 'main' && places.length > 1 && (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Ort</Text>
            <RadioGroup
              options={places.map((p) => p.ags)}
              value={guestPlace?.ags ?? home.ags}
              onChange={(ags) => draft.setPlaceAgs(ags === home.ags ? null : ags)}
              labels={Object.fromEntries(places.map((p) => [p.ags, p.name]))}
            />
            {guestPlace && (
              <Text style={[styles.disclaimer, { color: colors.textTertiary }]}>
                Bei deinem Beitrag steht „aus {home.name}“. In anderen Orten sind {GUEST_POSTS_PER_DAY} Beiträge am Tag möglich.
              </Text>
            )}
          </>
        )}

        {draft.feedType === 'main' && (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Kategorie</Text>
            <View style={styles.chipWrap}>
              {CATEGORIES.map((cat) => {
                const selected = draft.category === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => draft.setCategory(cat)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: selected ? colors.textPrimary : colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.chipText, { color: selected ? colors.background : colors.textPrimary }]}
                    >
                      {POST_CATEGORY_LABELS[cat]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Community-Richtlinien</Text>
        <View style={[styles.group, styles.guidelines, { backgroundColor: colors.surface }]}>
          {GUIDELINES.map((rule) => (
            <View key={rule} style={styles.guidelineRow}>
              <Ionicons name="checkmark" size={16} color={colors.textSecondary} />
              <Text style={[styles.guidelineText, { color: colors.textSecondary }]}>{rule}</Text>
            </View>
          ))}
        </View>
        <Text style={[styles.disclaimer, { color: colors.textTertiary }]}>
          Mit dem Posten stimmst du den Community-Richtlinien und der Datenschutzerklärung zu.
        </Text>
      </ScrollView>
      <View style={styles.bottomCta}>
        <Pressable
          onPress={onBack}
          style={[styles.cta, { backgroundColor: colors.primary }]}
          accessibilityRole="button"
        >
          <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Fertig</Text>
        </Pressable>
      </View>
    </View>
  );
}

// ─── Schedule ───────────────────────────────────────────────

function ScheduleView({ onBack }: { onBack: () => void }) {
  const { colors, isDark } = useTheme();
  const draft = useCreatePost();
  const [date, setDate] = useState<Date>(() => draft.scheduledAt ?? defaultScheduleDate());
  // Bounds are taken once when the view opens; posting checks the time again.
  const [{ minDate, maxDate }] = useState(() => ({
    minDate: minScheduleDate(),
    maxDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
  }));
  const tooEarly = date.getTime() < minDate.getTime();

  const openAndroid = (mode: 'date' | 'time') => {
    DateTimePickerAndroid.open({
      value: date,
      mode,
      is24Hour: true,
      minimumDate: mode === 'date' ? minDate : undefined,
      maximumDate: mode === 'date' ? maxDate : undefined,
      onChange: (event, picked) => {
        if (event.type === 'set' && picked) setDate(picked);
      },
    });
  };

  const apply = () => {
    if (tooEarly) return;
    draft.setScheduledAt(date);
    onBack();
  };

  return (
    <View style={styles.flex}>
      <SheetHeader title="Beitrag planen" left={<BackButton onPress={onBack} />} />
      <View style={[styles.flex, styles.scheduleBody]}>
        <Text style={[styles.scheduleSummary, { color: colors.textPrimary }]}>
          Wird {formatScheduleTime(date)} gepostet
        </Text>
        {tooEarly && (
          <Text style={[styles.scheduleHint, { color: colors.error }]}>
            Wähle einen Zeitpunkt, der mindestens 5 Minuten entfernt ist.
          </Text>
        )}

        {Platform.OS === 'ios' ? (
          <DateTimePicker
            value={date}
            mode="datetime"
            display="spinner"
            locale="de-DE"
            minuteInterval={5}
            minimumDate={minDate}
            maximumDate={maxDate}
            themeVariant={isDark ? 'dark' : 'light'}
            textColor={colors.textPrimary}
            onChange={(_, picked) => picked && setDate(picked)}
            style={styles.iosPicker}
          />
        ) : (
          <View style={[styles.group, { backgroundColor: colors.surface }]}>
            <Pressable style={styles.groupRow} onPress={() => openAndroid('date')} accessibilityRole="button">
              <Text style={[styles.groupRowText, { color: colors.textPrimary }]}>Datum</Text>
              <Text style={[styles.groupRowValue, { color: colors.textSecondary }]}>
                {date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' })}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.groupRow,
                { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              ]}
              onPress={() => openAndroid('time')}
              accessibilityRole="button"
            >
              <Text style={[styles.groupRowText, { color: colors.textPrimary }]}>Uhrzeit</Text>
              <Text style={[styles.groupRowValue, { color: colors.textSecondary }]}>
                {date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr
              </Text>
            </Pressable>
          </View>
        )}
      </View>
      <View style={styles.bottomCta}>
        {draft.scheduledAt && (
          <Pressable
            onPress={() => {
              draft.setScheduledAt(null);
              onBack();
            }}
            style={styles.textBtn}
            accessibilityRole="button"
          >
            <Text style={[styles.textBtnLabel, { color: colors.textSecondary }]}>Sofort posten</Text>
          </Pressable>
        )}
        <Pressable
          onPress={apply}
          disabled={tooEarly}
          style={[styles.cta, { backgroundColor: tooEarly ? colors.disabled : colors.primary }]}
          accessibilityRole="button"
          accessibilityState={{ disabled: tooEarly }}
        >
          <Text style={[styles.ctaText, { color: tooEarly ? colors.disabledText : colors.onPrimary }]}>
            Übernehmen
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

// ─── Scheduled posts ────────────────────────────────────────

function scheduledFailureText(error: string | null): string {
  if (!error) return 'Konnte nicht gepostet werden';
  if (error.includes('RATE_LIMIT') || error.includes('GUEST_LIMIT')) return 'Nicht gepostet: Limit erreicht';
  if (error.includes('LOCATION_REQUIRED')) return 'Nicht gepostet: Standort nicht bestätigt';
  if (error.includes('ACCOUNT_TOO_YOUNG')) return 'Nicht gepostet: Konto jünger als 24 Stunden';
  return 'Konnte nicht gepostet werden';
}

function ScheduledListView({ onBack }: { onBack: () => void }) {
  const { colors } = useTheme();
  const { user } = useUser();
  const walletAddress = user?.wallet_address || '';
  const [items, setItems] = useState<ScheduledPostRecord[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    if (!walletAddress) return;
    listScheduledPosts(walletAddress)
      .then((rows) => {
        setItems(rows);
        setFailed(false);
      })
      .catch(() => {
        setItems([]);
        setFailed(true);
      });
  };
  useEffect(load, [walletAddress]);

  const remove = (item: ScheduledPostRecord) => {
    Alert.alert('Geplanten Beitrag löschen?', 'Er wird nicht gepostet.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          setItems((prev) => prev?.filter((p) => p.id !== item.id) ?? prev);
          try {
            await cancelScheduledPost(item.id, walletAddress);
          } catch {
            load();
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.flex}>
      <SheetHeader title="Geplante Beiträge" left={<BackButton onPress={onBack} />} />
      {items === null ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.centered}>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
            {failed ? 'Konnte nicht geladen werden' : 'Nichts geplant'}
          </Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {failed
              ? 'Prüfe deine Verbindung und versuche es erneut.'
              : 'Tippe beim Schreiben auf die Uhr, um einen Beitrag später zu posten.'}
          </Text>
          {failed && (
            <Pressable onPress={load} style={styles.textBtn} accessibilityRole="button">
              <Text style={[styles.textBtnLabel, { color: colors.textPrimary }]}>Erneut versuchen</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <ScrollView style={styles.flex} contentContainerStyle={styles.optionsContent}>
          {items.map((item) => {
            const media = item.payload.media_urls?.length ?? (item.payload.video_url ? 1 : 0);
            const text =
              item.payload.content?.trim() ||
              (media > 0 ? `${media} ${media === 1 ? 'Datei' : 'Dateien'}` : 'Beitrag ohne Text');
            return (
              <View key={item.id} style={[styles.scheduledRow, { borderBottomColor: colors.border }]}>
                <View style={styles.flex}>
                  <Text
                    style={[
                      styles.scheduledWhen,
                      { color: item.status === 'failed' ? colors.error : colors.textSecondary },
                    ]}
                  >
                    {item.status === 'failed'
                      ? scheduledFailureText(item.error)
                      : `Wird ${formatScheduleTime(new Date(item.scheduled_at))} gepostet`}
                  </Text>
                  <Text style={[styles.scheduledText, { color: colors.textPrimary }]} numberOfLines={3}>
                    {text}
                  </Text>
                </View>
                <Pressable
                  onPress={() => remove(item)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Geplanten Beitrag löschen"
                >
                  <Ionicons name="trash-outline" size={20} color={colors.textSecondary} />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: PAD,
    paddingTop: 4,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerSide: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerSideRight: {
    justifyContent: 'flex-end',
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: 'MonaSans-Bold',
  },
  headerAction: {
    fontSize: 16,
    fontFamily: 'MonaSans-Regular',
  },
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 24,
  },
  scheduleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: PAD,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
  },
  scheduleBannerText: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'MonaSans-Regular',
  },
  authorRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: PAD,
  },
  authorText: {
    flex: 1,
  },
  authorLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 22,
  },
  authorName: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: 'MonaSans-SemiBold',
  },
  authorFeed: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: 'MonaSans-Regular',
  },
  textInput: {
    paddingTop: 2,
    paddingBottom: 0,
    paddingHorizontal: 0,
    fontSize: 16,
    lineHeight: 23,
    fontFamily: 'MonaSans-Regular',
    minHeight: 46,
    textAlignVertical: 'top',
  },
  charCount: {
    textAlign: 'right',
    paddingHorizontal: PAD,
    fontSize: 12,
    fontFamily: 'MonaSans-Regular',
    fontVariant: ['tabular-nums'],
  },
  attachment: {
    marginLeft: INDENT,
    marginRight: PAD,
    marginTop: 12,
  },
  attachmentRemove: {
    position: 'absolute',
    top: -8,
    right: -8,
  },
  mediaRemove: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
  removeBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  stickerPreview: {
    width: 120,
    height: 120,
  },
  pollRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  pollInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: 'MonaSans-Regular',
  },
  pollFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  pollLink: {
    fontSize: 14,
    fontFamily: 'MonaSans-Medium',
  },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: INDENT - 8,
    marginTop: 10,
  },
  toolBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreList: {
    marginLeft: INDENT,
    marginRight: PAD,
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  moreText: {
    fontSize: 15,
    fontFamily: 'MonaSans-Regular',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: PAD,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerOptions: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
  },
  footerOptionsText: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: 'MonaSans-Medium',
  },
  scheduleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postBtn: {
    minWidth: 92,
    height: 44,
    paddingHorizontal: 22,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postBtnText: {
    fontSize: 16,
    fontFamily: 'MonaSans-SemiBold',
  },
  optionsContent: {
    paddingHorizontal: PAD,
    paddingBottom: 24,
  },
  sectionLabel: {
    fontSize: 14,
    fontFamily: 'MonaSans-Medium',
    marginTop: 20,
    marginBottom: 8,
  },
  group: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
  },
  groupRowText: {
    flexShrink: 1,
    fontSize: 16,
    fontFamily: 'MonaSans-SemiBold',
  },
  groupRowValue: {
    fontSize: 15,
    fontFamily: 'MonaSans-Regular',
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 14,
    fontFamily: 'MonaSans-Medium',
  },
  guidelines: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  guidelineRow: {
    flexDirection: 'row',
    gap: 10,
  },
  guidelineText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'MonaSans-Regular',
  },
  disclaimer: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'MonaSans-Regular',
    marginTop: 12,
  },
  bottomCta: {
    paddingHorizontal: PAD,
    paddingTop: 8,
    gap: 4,
  },
  cta: {
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    fontSize: 16,
    fontFamily: 'MonaSans-SemiBold',
  },
  textBtn: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBtnLabel: {
    fontSize: 15,
    fontFamily: 'MonaSans-Medium',
  },
  scheduleBody: {
    paddingHorizontal: PAD,
    paddingTop: 20,
  },
  scheduleSummary: {
    fontSize: 17,
    fontFamily: 'MonaSans-SemiBold',
    marginBottom: 8,
  },
  scheduleHint: {
    fontSize: 14,
    fontFamily: 'MonaSans-Regular',
    marginBottom: 8,
  },
  iosPicker: {
    alignSelf: 'stretch',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: 'MonaSans-SemiBold',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'MonaSans-Regular',
    textAlign: 'center',
  },
  scheduledRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scheduledWhen: {
    fontSize: 13,
    fontFamily: 'MonaSans-Medium',
    marginBottom: 4,
  },
  scheduledText: {
    fontSize: 15,
    lineHeight: 21,
    fontFamily: 'MonaSans-Regular',
  },
});
