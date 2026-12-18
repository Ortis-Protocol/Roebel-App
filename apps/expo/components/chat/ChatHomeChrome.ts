import { createContext, useContext } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/**
 * How the chat home is framed. As the org shell's Chat tab it has no back button and must leave
 * room for the floating bottom bar; as the /chat route it keeps its own back button.
 * `onScroll` (tab only) lets the list slide the bottom bar away while scrolling down.
 */
export type ChatHomeChrome = {
  showBack: boolean;
  bottomExtra: number;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
};

export const ChatHomeChromeContext = createContext<ChatHomeChrome>({ showBack: true, bottomExtra: 0 });

export function useChatHomeChrome(): ChatHomeChrome {
  return useContext(ChatHomeChromeContext);
}
