import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useUser } from '@/context/UserContext';
import { useAccount } from '@/context/AccountContext';
import { useRequireAuth } from '@/context/AuthGateContext';
import { usePendingPostFeedback } from '@/context/PendingPostFeedbackContext';
import { CreatePostProvider, useCreatePost, type CreatePostDraft } from '@/context/CreatePostContext';
import {
  createPost,
  createPoll,
  schedulePost,
  mirrorPublishedScheduledPosts,
  PostingDeniedError,
  type ScheduledPostPayload,
} from '@/lib/supabase-posts';
import { GUEST_POSTS_PER_DAY, postPlaceFields } from '@/lib/guest-posts';
import { getPlacePrefsSnapshot } from '@/lib/place-prefs';
import { contentPlaceAgs } from '@/lib/place-scope';
import { mediaToPostColumns, type PostMediaItem } from '@/lib/utils/post-media';
import type { FeedType, LinkedDealRef, LinkedMiniAppRef } from '@/lib/types/feed';
import type { EventRecord, MarketplaceListingRecord } from '@/lib/types';
import PostComposerSheet, { type ComposerView } from '@/components/feed/composer/PostComposerSheet';
import PostingSnackbar, { type PostingJob } from '@/components/feed/composer/PostingSnackbar';
import { formatScheduleTime } from '@/components/feed/composer/schedule-format';

export type ComposerParams = {
  feedType?: FeedType;
  /** Prefilled text; never overwrites what the person already typed. */
  initialText?: string;
  quotedPostId?: string;
  linkedEvent?: Pick<EventRecord, 'id' | 'title' | 'date' | 'time' | 'location' | 'image_url' | 'category'>;
  linkedListing?: Pick<
    MarketplaceListingRecord,
    'id' | 'title' | 'price' | 'price_type' | 'category' | 'condition' | 'media_urls' | 'neighborhood'
  >;
  linkedDeal?: LinkedDealRef;
  linkedMiniApp?: LinkedMiniAppRef;
  /** Open on the list of scheduled posts. */
  view?: ComposerView;
};

type ComposerContextValue = {
  /** Open the post composer sheet over the current screen (asks for login first). */
  openComposer: (params?: ComposerParams) => void;
};

const ComposerContext = createContext<ComposerContextValue | null>(null);

function denialMessage(err: PostingDeniedError): string {
  switch (err.code) {
    case 'LOCATION_REQUIRED':
      return 'Bitte bestätige kurz, dass du gerade in Röbel/Müritz bist.';
    case 'ACCOUNT_TOO_YOUNG':
      return 'Posten ist erst 24 Stunden nach Account-Erstellung möglich.';
    case 'RATE_LIMIT_DAY':
      return 'Du hast dein Tageslimit erreicht.';
    case 'RATE_LIMIT_WEEK':
      return 'Du hast dein Wochenlimit erreicht.';
    case 'GUEST_LIMIT_DAY':
      return `In anderen Orten kannst du höchstens ${GUEST_POSTS_PER_DAY} Beiträge am Tag schreiben.`;
    case 'GUEST_PLACE_UNKNOWN':
      return 'In diesem Ort kannst du noch nicht posten.';
    default:
      return 'Beitrag konnte nicht erstellt werden.';
  }
}

function scheduleErrorMessage(err: unknown): string {
  const message = (err as { message?: string })?.message ?? '';
  if (message.includes('SCHEDULE_LIMIT')) return 'Du hast schon 20 geplante Beiträge.';
  if (message.includes('SCHEDULE_TIME_INVALID')) return 'Der Zeitpunkt liegt nicht in der Zukunft.';
  return 'Beitrag konnte nicht geplant werden.';
}

function ComposerHost({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const draft = useCreatePost();
  const { user } = useUser();
  const { activeAccount } = useAccount();
  const requireAuth = useRequireAuth();
  const { signal: signalPostFeedback } = usePendingPostFeedback();
  const walletAddress = user?.wallet_address || '';

  const [visible, setVisible] = useState(false);
  const [initialView, setInitialView] = useState<ComposerView>('compose');
  const [job, setJob] = useState<PostingJob | null>(null);

  // Latest values for the stable callbacks below.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });

  const openComposer = useCallback(
    (params: ComposerParams = {}) => {
      requireAuth(() => {
        const d = draftRef.current;
        const attaches =
          !!params.quotedPostId ||
          !!params.linkedEvent ||
          !!params.linkedListing ||
          !!params.linkedDeal ||
          !!params.linkedMiniApp;
        const draftIsEmpty =
          !d.content.trim() && d.media.length === 0 && !d.isPoll && !d.stadtkasseSnapshot && !d.quotedPostId;
        // Something to attach starts a fresh post; a plain open keeps an unfinished draft.
        if (attaches) d.reset();
        if (params.feedType && (attaches || draftIsEmpty)) d.setFeedType(params.feedType);
        if (params.initialText && (attaches || !d.content)) d.setContent(params.initialText.slice(0, 500));
        if (params.linkedEvent) d.setLinkedEvent(params.linkedEvent.id, params.linkedEvent);
        if (params.linkedListing) d.setLinkedMarketplace(params.linkedListing.id, params.linkedListing);
        if (params.linkedDeal) d.setLinkedDeal(params.linkedDeal.id, params.linkedDeal);
        if (params.linkedMiniApp) d.setLinkedMiniApp(params.linkedMiniApp.id, params.linkedMiniApp);
        if (params.quotedPostId) {
          const id = params.quotedPostId;
          d.setQuotedPost(id, null);
          void import('@/lib/supabase-posts').then(({ fetchPostById }) =>
            fetchPostById(id).then((p) => {
              if (draftRef.current.quotedPostId === id) draftRef.current.setQuotedPost(id, p);
            }),
          );
        }
        setInitialView(params.view ?? 'compose');
        setJob((current) => (current?.phase === 'posting' ? current : null));
        setVisible(true);
      });
    },
    [requireAuth],
  );

  // Scheduled posts that went live while the app was closed get signed onto
  // the public record by this device.
  useEffect(() => {
    if (walletAddress) void mirrorPublishedScheduledPosts(walletAddress);
  }, [walletAddress]);

  const submit = useCallback(
    async (snapshot: CreatePostDraft, mediaItems: PostMediaItem[]) => {
      if (!walletAddress) return;
      const scheduledAt = snapshot.scheduledAt;
      const thumbnail = mediaItems.find((m) => m.type === 'image')?.url ?? null;
      setVisible(false);
      setJob({ phase: 'posting', scheduled: !!scheduledAt, thumbnail });
      draftRef.current.reset();

      const fallbackText = snapshot.linkedEventId
        ? 'Schaut euch dieses Event an!'
        : snapshot.linkedMarketplaceId
          ? 'Schaut euch diese Anzeige an!'
          : snapshot.linkedMiniAppId
            ? 'Schaut euch diese Mini-App an!'
            : snapshot.linkedDealId
              ? 'Schaut euch dieses Angebot an!'
              : '';
      const payload: ScheduledPostPayload = {
        account_id: activeAccount?.id,
        content: snapshot.content.trim() || fallbackText,
        category: snapshot.category,
        feed_type: snapshot.feedType,
        post_type: snapshot.quotedPostId ? 'quote' : snapshot.postType,
        quoted_post_id: snapshot.quotedPostId || undefined,
        // Images + videos in order; first video also in video_url for old builds.
        ...mediaToPostColumns(mediaItems),
        linked_event_id: snapshot.linkedEventId || undefined,
        linked_marketplace_id: snapshot.linkedMarketplaceId || undefined,
        linked_mini_app_id: snapshot.linkedMiniAppId || undefined,
        linked_deal_id: snapshot.linkedDealId || undefined,
        sticker_reward_id: snapshot.sticker?.id ?? null,
        stadtkasse_snapshot: snapshot.stadtkasseSnapshot ?? undefined,
        reply_audience: snapshot.replyAudience,
        // Stadt and App belong to the own town; only "Für Alle" can go to another place.
        ...(snapshot.feedType === 'main'
          ? postPlaceFields(snapshot.placeAgs, getPlacePrefsSnapshot().homeAgs)
          : {}),
      };
      const pollOptions = snapshot.isPoll
        ? snapshot.pollOptions.map((o) => o.trim()).filter((o) => o.length > 0)
        : [];
      const hasPoll = pollOptions.length >= 2;

      try {
        if (scheduledAt) {
          await schedulePost(
            walletAddress,
            {
              ...payload,
              // The server publishes it later and does not know the home town.
              place_ags: payload.place_ags ?? contentPlaceAgs(),
              ...(hasPoll ? { poll: { poll_type: snapshot.pollType, options: pollOptions } } : {}),
            },
            scheduledAt,
          );
          setJob({ phase: 'scheduled', label: formatScheduleTime(scheduledAt) });
          return;
        }

        // Enrollment lives in the full-screen consent (PublicRecordConsent);
        // here we only nudge the backfill along. No-ops when not enrolled.
        void import('@/lib/nostr/publish')
          .then(({ retryPendingPublications }) => retryPendingPublications(walletAddress))
          .catch(() => {});

        const post = await createPost({ wallet_address: walletAddress, ...payload });
        if (!post) throw new Error('create_failed');

        if (hasPoll) {
          await createPoll({
            post_id: post.id,
            poll_type: snapshot.pollType,
            options: pollOptions,
            expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          });
        }

        setJob({ phase: 'done', postId: post.id });
        // The feed refreshes its lists; this snackbar already tells the person.
        signalPostFeedback({ message: 'Beitrag veröffentlicht!', silent: true });
      } catch (err) {
        if (!(err instanceof PostingDeniedError)) console.error('Error creating post:', err);
        // Nothing is lost: the draft goes back into the composer.
        draftRef.current.restore(snapshot);
        setJob({
          phase: 'error',
          message:
            err instanceof PostingDeniedError
              ? denialMessage(err)
              : scheduledAt
                ? scheduleErrorMessage(err)
                : 'Beitrag konnte nicht gepostet werden.',
        });
      }
    },
    [walletAddress, activeAccount?.id, signalPostFeedback],
  );

  const handleSnackbarAction = useCallback(() => {
    const current = job;
    setJob(null);
    if (!current) return;
    if (current.phase === 'done') router.push(`/post/${current.postId}` as any);
    else if (current.phase === 'scheduled') openComposer({ view: 'scheduled' });
    else if (current.phase === 'error') openComposer();
  }, [job, router, openComposer]);

  const value = useMemo<ComposerContextValue>(() => ({ openComposer }), [openComposer]);

  return (
    <ComposerContext.Provider value={value}>
      {children}
      <PostComposerSheet
        visible={visible}
        initialView={initialView}
        onClose={() => setVisible(false)}
        onSubmit={submit}
      />
      <PostingSnackbar job={job} onAction={handleSnackbarAction} onDismiss={() => setJob(null)} />
    </ComposerContext.Provider>
  );
}

/**
 * Root home of the post composer: the bottom sheet, the draft behind it and
 * the "Wird gepostet…" snackbar live above the navigator, so posting carries
 * on after the sheet closes and no screen has to mount any of it.
 */
export function ComposerProvider({ children }: { children: React.ReactNode }) {
  return (
    <CreatePostProvider>
      <ComposerHost>{children}</ComposerHost>
    </CreatePostProvider>
  );
}

export function useComposer(): ComposerContextValue {
  const ctx = useContext(ComposerContext);
  if (!ctx) throw new Error('useComposer must be used within ComposerProvider');
  return ctx;
}
