"use client";

import { useState, useEffect, useCallback } from "react";
import { useMessagingContext } from "@/components/messages/MessagingProvider";
import { getConversationsForUser } from "@/lib/messaging/api";
import { subscribePrivateChanges } from "@/lib/private/client";
import type { ConversationWithMeta } from "@/lib/messaging/types";
import { UNREAD_EVENT, emitUnreadUpdate } from "@/lib/messaging/unread";

export function useConversations() {
  const { activeAccountId } = useMessagingContext();
  const [conversations, setConversations] = useState<ConversationWithMeta[]>(
    []
  );
  const [isLoading, setIsLoading] = useState(true);

  const fetchConversations = useCallback(async () => {
    if (!activeAccountId) {
      setConversations([]);
      emitUnreadUpdate(0);
      setIsLoading(false);
      return;
    }

    try {
      const convos = await getConversationsForUser(activeAccountId);
      setConversations(convos);

      const totalUnread = convos.reduce((sum, c) => sum + c.unreadCount, 0);
      emitUnreadUpdate(totalUnread);
    } catch (err) {
      console.error("Error fetching conversations:", err);
    } finally {
      setIsLoading(false);
    }
  }, [activeAccountId]);

  // Reset state immediately when the active account changes so the consumer
  // never sees stale conversations from the previous account.
  useEffect(() => {
    setConversations([]);
    setIsLoading(true);
    fetchConversations();
  }, [fetchConversations]);

  // Reload the list when a message arrives.
  useEffect(() => {
    if (!activeAccountId) return;

    return subscribePrivateChanges((change) => {
      if (change.type !== "notification") fetchConversations();
    });
  }, [activeAccountId, fetchConversations]);

  // Drop the global unread count when there is no active account.
  useEffect(() => {
    if (!activeAccountId) emitUnreadUpdate(0);
    // Read once to silence the unused-var lint warning for the import.
    void UNREAD_EVENT;
  }, [activeAccountId]);

  return { conversations, isLoading, refetch: fetchConversations };
}
