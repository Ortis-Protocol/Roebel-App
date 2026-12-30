"use client";

import { useState, useEffect, useCallback } from "react";
import { useMessagingContext } from "@/components/messages/MessagingProvider";
import {
  getMessages,
  sendMessage as apiSendMessage,
  markConversationRead,
} from "@/lib/messaging/api";
import { subscribePrivateChanges } from "@/lib/private/client";
import type { Message } from "@/lib/messaging/types";

export function useMessages(conversationId: string | null) {
  const { activeAccountId } = useMessagingContext();
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Load messages whenever the conversation OR active account changes.
  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }

    let cancelled = false;

    async function load() {
      setIsLoading(true);
      try {
        const msgs = await getMessages(conversationId!);
        if (!cancelled) setMessages(msgs);
      } catch (err) {
        console.error("Error loading messages:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [conversationId, activeAccountId]);

  // Fetch new messages of this conversation when they arrive.
  useEffect(() => {
    if (!conversationId) return;

    let cancelled = false;
    const unsubscribe = subscribePrivateChanges((change) => {
      if (change.type === "notification") return;
      if (change.type === "message" && change.conversationId && change.conversationId !== conversationId) return;
      getMessages(conversationId, 30)
        .then((newest) => {
          if (cancelled) return;
          setMessages((prev) => {
            const known = new Set(prev.map((m) => m.id));
            const added = newest.filter((m) => !known.has(m.id));
            return added.length === 0 ? prev : [...prev, ...added];
          });
        })
        .catch((err) => console.warn("Error updating messages:", err));
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [conversationId]);

  // Mark as read for the ACTIVE account when messages change.
  useEffect(() => {
    if (messages.length > 0 && conversationId && activeAccountId) {
      markConversationRead(conversationId, activeAccountId);
    }
  }, [messages, conversationId, activeAccountId]);

  const sendMessage = useCallback(
    async (text: string) => {
      if (!conversationId || !activeAccountId || !text.trim()) return;
      const sent = await apiSendMessage(conversationId, activeAccountId, text.trim());
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
    },
    [conversationId, activeAccountId]
  );

  return { messages, isLoading, sendMessage };
}
