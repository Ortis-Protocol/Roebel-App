/** The hidden pill lies on top of the nav bar: it must give up its touches. */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

let mockReact: ((next: boolean, previous: boolean | null) => void) | null = null;
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Easing: { out: (f: unknown) => f, in: (f: unknown) => f, cubic: (t: number) => t },
  runOnJS: (fn: unknown) => fn,
  useAnimatedReaction: (_: unknown, react: typeof mockReact) => {
    mockReact = react;
  },
  useAnimatedStyle: (fn: () => object) => fn(),
  withTiming: (v: number) => v,
}));

import ScrollFadePill from '../ScrollFadePill';

it('takes touches only while it is shown', () => {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(
      <ScrollFadePill visible={{ value: true } as never} bottom={90}>
        {null}
      </ScrollFadePill>,
    );
  });
  const props = () => r.root.findByType('AnimatedView' as never).props;
  expect(props().pointerEvents).toBe('box-none');
  act(() => mockReact!(false, true));
  expect(props().pointerEvents).toBe('none');
  expect(props().importantForAccessibility).toBe('no-hide-descendants');
  act(() => mockReact!(true, false));
  expect(props().pointerEvents).toBe('box-none');
});
