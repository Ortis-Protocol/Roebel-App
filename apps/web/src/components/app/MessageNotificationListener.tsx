"use client";

import { useEffect } from "react";
import { useMessagingContext } from "@/components/messages/MessagingProvider";
import { getUnreadCount as fetchUnreadCount } from "@/lib/messaging/api";
import { emitUnreadUpdate } from "@/lib/messaging/unread";
import { subscribePrivateChanges } from "@/lib/private/client";

/**
 * Background listener mounted at AppShell level. Fetches initial unread count
 * for the ACTIVE account and listens for new incoming messages
 * to keep the badge updated. Re-subscribes when the user switches account.
 */
export function MessageNotificationListener() {
  const { activeAccountId } = useMessagingContext();

  useEffect(() => {
    if (!activeAccountId) {
      emitUnreadUpdate(0);
      return;
    }

    fetchUnreadCount(activeAccountId).then((count) => {
      emitUnreadUpdate(count);
    });

    return subscribePrivateChanges((change) => {
      if (change.type === "notification") return;
      fetchUnreadCount(activeAccountId).then((count) => {
        emitUnreadUpdate(count);
      });
    });
  }, [activeAccountId]);

  return null;
}
