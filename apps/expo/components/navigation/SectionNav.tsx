/**
 * Keeps ONE glass bar per main section alive beside the section's page.
 *
 * The page is replaced once (skeleton → page, components/sections/DeferredSection) and held still
 * while another section is on screen (./FreezeHidden). Drawn inside the page, the bar went through
 * both: Reanimated detaches a held view and re-attaches it a frame after it is shown again, so the
 * selected pill flashed at the place it had when the section was left (Max 2026-12-29).
 *
 * So the page only DESCRIBES its bar: <BottomNavigation> inside a section reports its props here and
 * draws nothing, and the host draws the bar above the page. It is never held and never replaced,
 * and so always at the same point of the slide as every other section's bar.
 *
 * Glass style only: the standard bar has no sliding pill and lives in the page's own overlay.
 */
import React, { createContext, useContext, useState, type RefObject } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import BottomNavigationBar, { type BottomNavigationProps } from '@/components/navigation/BottomNavigationBar';
import { GlassTargetProvider } from '@/components/GlassSurface';
import { useNavBarStyle } from '@/lib/nav-bar-style';
import type { MainTab } from '@/lib/navigation/goToTab';
import { NavReflectionProvider, type NavReflectionStore } from '@/lib/navigation/nav-reflection';

export type SectionNavReport = {
  props: BottomNavigationProps;
  /** The page's blur target and picture rows: contexts the host sits outside of. */
  glassTarget: RefObject<ViewInstance | null> | null;
  reflection: NavReflectionStore | null;
};

const SectionNavContext = createContext<((report: SectionNavReport) => void) | null>(null);

/** Set inside a main section: where its bar is reported to. */
export function useSectionNav() {
  return useContext(SectionNavContext);
}

/** Pure: does the bar look and behave the same with both reports? */
export function sameReport(a: SectionNavReport | null, b: SectionNavReport): boolean {
  if (!a || a.glassTarget !== b.glassTarget || a.reflection !== b.reflection) return false;
  const keys = new Set([...Object.keys(a.props), ...Object.keys(b.props)]) as Set<keyof BottomNavigationProps>;
  return [...keys].every((key) => Object.is(a.props[key], b.props[key]));
}

export default function SectionNavHost({ tab, children }: { tab: MainTab; children: React.ReactNode }) {
  const glass = useNavBarStyle() === 'glass';
  const [report, setReport] = useState<SectionNavReport | null>(null);
  const [receive] = useState(
    () => (next: SectionNavReport) => setReport((current) => (sameReport(current, next) ? current : next)),
  );

  return (
    <View style={styles.section}>
      <SectionNavContext.Provider value={receive}>{children}</SectionNavContext.Provider>
      {glass ? (
        <GlassTargetProvider target={report?.glassTarget ?? null}>
          <NavReflectionProvider value={report?.reflection ?? null}>
            <View style={styles.nav} pointerEvents="box-none">
              <BottomNavigationBar {...report?.props} activeTab={tab} />
            </View>
          </NavReflectionProvider>
        </GlassTargetProvider>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { flex: 1 },
  nav: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
