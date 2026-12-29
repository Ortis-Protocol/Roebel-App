import React from 'react';
import DeferredSection from '@/components/sections/DeferredSection';
import { SearchShell } from '@/components/sections/SectionShells';

/** The page itself: components/sections/SearchSection. */
export default function SearchTab() {
  return <DeferredSection tab="search" shell={<SearchShell />} />;
}
