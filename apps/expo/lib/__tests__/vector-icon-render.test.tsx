import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Feather, Ionicons } from '../../components/icons/vector';

jest.mock('react-native-svg', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: View, Path: 'Path' };
});

function render(el: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(el);
  });
  return tree;
}

describe('vector icons', () => {
  it('draws the icon as a path in the given colour', () => {
    const path = render(<Ionicons name="play" size={24} color="#FFFFFF" />).root.findByType('Path' as never);
    expect(path.props.fill).toBe('#FFFFFF');
    expect(path.props.d.length).toBeGreaterThan(10);
  });

  it('lets a colour in the style win and keeps the other styles on the box', () => {
    const tree = render(<Feather name="x" size={20} color="black" style={{ color: 'white', marginLeft: 4 }} />);
    expect(tree.root.findByType('Path' as never).props.fill).toBe('white');
    const box = StyleSheet.flatten((tree.toJSON() as renderer.ReactTestRendererJSON).props.style);
    expect(box).toMatchObject({ marginLeft: 4, minWidth: 20 });
    expect(box.color).toBeUndefined();
  });
});
