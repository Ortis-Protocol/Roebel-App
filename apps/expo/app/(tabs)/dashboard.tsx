import React from 'react';
import DeferredSection from '@/components/sections/DeferredSection';
import { DashboardShell } from '@/components/sections/SectionShells';

/** The page itself: components/sections/DashboardSection. */
export default function DashboardTab() {
  return <DeferredSection tab="dashboard" shell={<DashboardShell />} />;
}
