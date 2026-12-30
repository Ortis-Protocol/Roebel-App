import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useActiveAccount } from 'thirdweb/react';
import { subscribePrivateChanges } from '@/lib/private-live';
import { useUser } from '@/context/UserContext';
import { useAccount } from '@/context/AccountContext';
import {
  fetchUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getUnreadNotificationCount,
} from '@/lib/supabase-member-notifications';
import { acceptInvite, declineInvite } from '@/lib/supabase-invites';
import type { UserNotification } from '@/lib/types';

export default function useUserNotifications() {
  const { user } = useUser();
  const { refreshAccounts } = useAccount();
  const account = useActiveAccount();
  const walletAddress = user?.wallet_address;

  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const pageRef = useRef(0);

  const load = useCallback(async (interactive = false) => {
    if (!walletAddress) return;
    try {
      const { data, hasMore: more } = await fetchUserNotifications(0, { interactive });
      const count = await getUnreadNotificationCount();
      setNotifications(data);
      setHasMore(more);
      setUnreadCount(count);
      pageRef.current = 0;
    } catch (err) {
      // Keep what is on screen; the next check or a pull to refresh tries again.
      console.warn('Notifications not loaded:', err);
    }
  }, [walletAddress]);

  // Initial load
  useEffect(() => {
    // Never show one person's list to the next one who signs in.
    setNotifications([]);
    setUnreadCount(0);
    setIsLoading(true);
    load().finally(() => setIsLoading(false));
  }, [load]);

  // Live updates
  useEffect(() => {
    if (!walletAddress) return;
    return subscribePrivateChanges((change) => {
      if (change.type === 'message') return;
      void (async () => {
        try {
          const { data } = await fetchUserNotifications(0);
          const count = await getUnreadNotificationCount();
          const fresh = new Set(data.map((n) => n.id));
          // Older pages the person has already scrolled to stay.
          setNotifications((prev) => [...data, ...prev.filter((n) => !fresh.has(n.id))]);
          setUnreadCount(count);
        } catch (err) {
          console.warn('Notifications not updated:', err);
        }
      })();
    });
  }, [walletAddress]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    await load(true);
    setIsRefreshing(false);
  }, [load]);

  const loadMore = useCallback(async () => {
    if (!walletAddress || isLoadingMore || !hasMore) return;

    setIsLoadingMore(true);
    const nextPage = pageRef.current + 1;
    try {
      const { data, hasMore: more } = await fetchUserNotifications(nextPage);
      setNotifications((prev) => {
        const known = new Set(prev.map((n) => n.id));
        return [...prev, ...data.filter((n) => !known.has(n.id))];
      });
      setHasMore(more);
      pageRef.current = nextPage;
    } catch (err) {
      console.warn('More notifications not loaded:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [walletAddress, isLoadingMore, hasMore]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await markNotificationRead(id);
    } catch (err) {
      console.error('Failed to mark notification as read:', err);
      return;
    }
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
  }, []);

  const markAllAsRead = useCallback(async () => {
    if (!walletAddress) return;
    // Skip org_invite — pending invitations stay unread until the user
    // explicitly accepts or declines so the bell keeps reminding them.
    setNotifications((prev) =>
      prev.map((n) => (n.type === 'org_invite' ? n : { ...n, is_read: true }))
    );
    setUnreadCount((prev) => {
      const remainingUnreadInvites = notifications.filter(
        (n) => n.type === 'org_invite' && !n.is_read
      ).length;
      return remainingUnreadInvites;
    });
    try {
      await markAllNotificationsRead();
    } catch (err) {
      console.error('Failed to mark all notifications as read:', err);
    }
  }, [walletAddress, notifications]);

  const handleAcceptInvite = useCallback(
    async (notification: UserNotification) => {
      if (!account) return;
      const invitationId = (notification.metadata as any)?.invitation_id;
      if (!invitationId) return;

      await acceptInvite(account, invitationId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notification.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      await refreshAccounts();
    },
    [account, refreshAccounts]
  );

  const handleDeclineInvite = useCallback(
    async (notification: UserNotification) => {
      if (!account) return;
      const invitationId = (notification.metadata as any)?.invitation_id;
      if (!invitationId) return;

      await declineInvite(account, invitationId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notification.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    },
    [account]
  );

  // Memoized so consumers (NotificationsContext) get a stable identity
  // between renders where none of these fields actually changed.
  return useMemo(
    () => ({
      notifications,
      unreadCount,
      isLoading,
      isRefreshing,
      isLoadingMore,
      hasMore,
      refresh,
      loadMore,
      markAsRead,
      markAllAsRead,
      acceptInvite: handleAcceptInvite,
      declineInvite: handleDeclineInvite,
    }),
    [
      notifications,
      unreadCount,
      isLoading,
      isRefreshing,
      isLoadingMore,
      hasMore,
      refresh,
      loadMore,
      markAsRead,
      markAllAsRead,
      handleAcceptInvite,
      handleDeclineInvite,
    ]
  );
}
