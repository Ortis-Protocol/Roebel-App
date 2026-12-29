import React, { memo } from 'react';
import { StyleSheet, View, type ColorValue, type StyleProp, type TextStyle, type ViewProps, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as FontIcons from '@expo/vector-icons';
import data from './glyphs.json';

/**
 * Stands in for `@expo/vector-icons` in app code (metro.config.js points the
 * import here). The package draws icons with fonts it loads at runtime; when that
 * load fails the icon is an empty <Text>, which left buttons blank on Android
 * after an OTA. These are the same glyphs drawn as SVG, so nothing has to load.
 *
 * New icon names need `node scripts/gen-vector-icons.cjs`; until then a name
 * without a path falls back to the font.
 */
type Family = keyof typeof data;
type FamilyData = { em: number; height: number; glyphs: Record<string, string | [string, number]> };

type Props = Omit<ViewProps, 'style'> & {
  name: string;
  size?: number;
  color?: ColorValue;
  style?: StyleProp<TextStyle>;
  onPress?: () => void;
};

const FONT_ICONS = {
  Ionicons: FontIcons.Ionicons,
  Feather: FontIcons.Feather,
  MaterialIcons: FontIcons.MaterialIcons,
  MaterialCommunityIcons: FontIcons.MaterialCommunityIcons,
};

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
});

function createSvgIconSet(family: Family) {
  const { em, height, glyphs } = data[family] as unknown as FamilyData;
  const FontIcon = FONT_ICONS[family] as unknown as React.ComponentType<Props>;

  function VectorIcon({ name, size, color, style, onPress, ...rest }: Props) {
    const glyph = Object.hasOwn(glyphs, name) ? glyphs[name] : undefined;
    if (!glyph) return <FontIcon name={name} size={size} color={color} style={style} onPress={onPress} {...rest} />;

    const { color: styleColor, fontSize, ...box } = StyleSheet.flatten(style) ?? {};
    const [d, advance] = typeof glyph === 'string' ? [glyph, em] : glyph;
    const px = size ?? fontSize ?? 12;
    // Same box as the font glyph: its advance width and the font's line height.
    const w = (px * advance) / em;
    const h = (px * height) / em;

    return (
      <View
        {...rest}
        style={[styles.box, { minWidth: w, minHeight: h }, box as ViewStyle]}
        {...(onPress ? { onStartShouldSetResponder: () => true, onResponderRelease: onPress } : null)}
      >
        <Svg width={w} height={h} viewBox={`0 0 ${advance} ${height}`} pointerEvents="none">
          <Path d={d} fill={styleColor ?? color ?? 'black'} />
        </Svg>
      </View>
    );
  }
  VectorIcon.displayName = `${family}Svg`;
  return memo(VectorIcon);
}

export const Ionicons = createSvgIconSet('Ionicons');
export const Feather = createSvgIconSet('Feather');
export const MaterialIcons = createSvgIconSet('MaterialIcons');
export const MaterialCommunityIcons = createSvgIconSet('MaterialCommunityIcons');
