import React from 'react';
import DeferredSection from '@/components/sections/DeferredSection';
import { ProfileShell } from '@/components/sections/SectionShells';

/** The page itself: components/sections/ProfileSection. */
export default function ProfileTab() {
  return <DeferredSection tab="profile" shell={<ProfileShell />} />;
}
