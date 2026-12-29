import React from 'react';
import DeferredSection from '@/components/sections/DeferredSection';
import { ExploreShell } from '@/components/sections/SectionShells';

/** The page itself: components/sections/ExploreSection. */
export default function ExploreTab() {
  return <DeferredSection tab="explore" shell={<ExploreShell />} />;
}
