/**
 * List + conversation side by side in the Chat section on an expanded window (≥ 840 dp:
 * a tablet, an unfolded Fold in landscape). The inbox stays on the left; a tapped direct chat
 * opens in the pane on the right instead of pushing a full-screen page.
 *
 *   ChatPaneContext      around the inbox: "open this conversation in the pane"
 *   EmbeddedChatContext  around the pane: tells the conversation screen which chat it shows
 *                        (it has no route params there) and that it has no back button
 *
 * Both are null on a phone and on a pushed /messages/<id> page, where everything works as before.
 */
import { createContext, useContext } from 'react';

export type ChatPane = {
  /** The direct conversation shown in the pane, or null. */
  selectedId: string | null;
  open: (conversationId: string) => void;
};

export const ChatPaneContext = createContext<ChatPane | null>(null);
export const EmbeddedChatContext = createContext<{ conversationId: string } | null>(null);

export function useChatPane(): ChatPane | null {
  return useContext(ChatPaneContext);
}

export function useEmbeddedChat(): { conversationId: string } | null {
  return useContext(EmbeddedChatContext);
}
