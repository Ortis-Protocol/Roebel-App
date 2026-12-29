import React from 'react';
import DeferredSection from '@/components/sections/DeferredSection';
import { ChatShell } from '@/components/sections/SectionShells';

/** The page itself: components/sections/ChatSection. */
export default function ChatTab() {
  return <DeferredSection tab="chat" shell={<ChatShell />} />;
}
