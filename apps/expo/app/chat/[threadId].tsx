import React, { useCallback, useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ThreadView } from '@/components/chat/ThreadView';

/** One agent chat as its own screen. `prefill`/`autoSend` come from "Für dich" (app/chat/inspiration.tsx). */
export default function ChatThreadScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ threadId: string; prefill?: string; autoSend?: string }>();
  const threadId = typeof params.threadId === 'string' ? params.threadId : '';
  const prefill = typeof params.prefill === 'string' ? params.prefill : '';
  const autoSend = params.autoSend === '1';
  const starter = useMemo(() => (prefill.trim() ? { text: prefill, autoSend } : null), [prefill, autoSend]);
  const clearStarter = useCallback(() => router.setParams({ prefill: undefined, autoSend: undefined }), [router]);
  return <ThreadView key={threadId} threadId={threadId} starter={starter} onStarterConsumed={clearStarter} />;
}
