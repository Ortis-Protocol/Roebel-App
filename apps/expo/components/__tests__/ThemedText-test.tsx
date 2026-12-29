import * as React from 'react';
import renderer, { act } from 'react-test-renderer';

// ThemeContext imports AsyncStorage, which has no native module under jest.
jest.mock('@/context/ThemeContext', () => {
  const { lightColors } = jest.requireActual('@/constants/theme');
  return { useTheme: () => ({ colors: lightColors, isDark: false, effectiveTheme: 'light' }) };
});

import { ThemedText } from '../ThemedText';

it(`renders correctly`, () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<ThemedText>Snapshot test!</ThemedText>);
  });

  expect(tree.toJSON()).toMatchSnapshot();
});
