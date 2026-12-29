/** The section's bar is drawn by the host and survives the page being replaced or held. */
import React, { Suspense, use } from 'react';
import TestRenderer, { act } from 'react-test-renderer';

let mockMounts = 0;
let mockUnmounts = 0;
let mockStyle = 'glass';
jest.mock('@/lib/nav-bar-style', () => ({ useNavBarStyle: () => mockStyle }));
jest.mock('@/lib/navigation/nav-reflection', () => ({
  useNavReflection: () => null,
  NavReflectionProvider: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/components/GlassSurface', () => ({
  useGlassTarget: () => null,
  GlassTargetProvider: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/components/navigation/BottomNavigationBar', () => ({
  __esModule: true,
  default: function Bar() {
    const { useLayoutEffect } = jest.requireActual('react');
    useLayoutEffect(() => {
      mockMounts += 1;
      return () => {
        mockUnmounts += 1;
      };
    }, []);
    return null;
  },
}));

import BottomNavigation from '@/components/BottomNavigation';
import BottomNavigationBar from '@/components/navigation/BottomNavigationBar';
import SectionNavHost from '../SectionNav';

const never = new Promise<never>(() => {});
function Hold({ on, children }: { on: boolean; children: React.ReactNode }) {
  if (on) use(never);
  return <>{children}</>;
}
function Page({ scrim }: { scrim: boolean }) {
  return <BottomNavigation activeTab="profile" glass scrim={scrim} />;
}
function Shell() {
  return <BottomNavigation activeTab="profile" glass />;
}
const tree = (page: React.ReactNode, held = false) => (
  <SectionNavHost tab="profile">
    <Suspense fallback={null}>
      <Hold on={held}>{page}</Hold>
    </Suspense>
  </SectionNavHost>
);

beforeEach(() => {
  mockMounts = 0;
  mockUnmounts = 0;
  mockStyle = 'glass';
});

it('keeps one bar through skeleton, page, hold and return', async () => {
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(tree(<Shell />));
  });
  await act(async () => r.update(tree(<Page scrim={false} />)));
  expect(r.root.findAllByType(BottomNavigationBar)).toHaveLength(1);
  expect(r.root.findByType(BottomNavigationBar).props).toMatchObject({ activeTab: 'profile', scrim: false });
  await act(async () => r.update(tree(<Page scrim={false} />, true)));
  await act(async () => r.update(tree(<Page scrim={false} />)));
  expect([mockMounts, mockUnmounts]).toEqual([1, 0]);
});

it('leaves the standard bar in the page', async () => {
  mockStyle = 'standard';
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(tree(<Page scrim />));
  });
  expect(r.root.findAllByType(BottomNavigationBar)).toHaveLength(1);
});

it('draws the bar in place outside a section', async () => {
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<Page scrim />);
  });
  expect(r.root.findAllByType(BottomNavigationBar)).toHaveLength(1);
});
