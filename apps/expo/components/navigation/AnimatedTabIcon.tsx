/**
 * A selected navigation icon whose parts move when its section is tapped (clock:
 * lib/navigation/tab-icon-motion, movement: lib/navigation/tab-icon-pose, art: tab-icon-art).
 *
 * Every moving part is its own small SVG view and only that view's transform animates, so the
 * vectors are not redrawn per frame and nothing runs on the JS thread while the next screen renders.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { MainTab } from '@/lib/navigation/goToTab';
import { movingTab, tabIconProgress } from '@/lib/navigation/tab-icon-motion';
import { iconPartPose, type IconPartMotion } from '@/lib/navigation/tab-icon-pose';
import type { IconArt, IconPath } from './tab-icon-art';

type IconProps = { width: number; height: number; color: string };

function Glyph({ paths, box, size, color }: { paths: IconPath[]; box: number; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`} fill="none">
      {paths.map((p) => (
        <Path
          key={p.d}
          d={p.d}
          fill={p.fill === false ? 'none' : color}
          fillRule={p.evenOdd ? 'evenodd' : 'nonzero'}
          stroke={p.stroke ? color : 'none'}
          strokeWidth={p.stroke ?? 0}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}

function MovingPart({ tab, motion, unit, children }: { tab: MainTab; motion: IconPartMotion; unit: number; children: React.ReactNode }) {
  const style = useAnimatedStyle(() => {
    'worklet';
    const pose = iconPartPose(motion, movingTab.value === tab ? tabIconProgress.value : 1);
    return {
      transform: [
        { translateX: pose.x * unit },
        { translateY: pose.y * unit },
        { rotate: `${pose.rotate}deg` },
        { scaleX: pose.scaleX },
        { scaleY: pose.scaleY },
      ],
    };
  }, [tab, motion, unit]);
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { transformOrigin: [motion.origin[0] * unit, motion.origin[1] * unit, 0] }, style]}
    >
      {children}
    </Animated.View>
  );
}

/** Same props as an SVG file import, so the bars and the rail render it like any other icon. */
export function animatedTabIcon(tab: MainTab, art: IconArt): React.ComponentType<IconProps> {
  function AnimatedTabIcon({ width, height, color }: IconProps) {
    const unit = width / art.box;
    return (
      <View style={{ width, height }} pointerEvents="none">
        {art.parts.map((part, i) => {
          const glyph = <Glyph paths={part.paths} box={art.box} size={width} color={color} />;
          return part.motion ? (
            <MovingPart key={i} tab={tab} motion={part.motion} unit={unit}>
              {glyph}
            </MovingPart>
          ) : (
            <View key={i} style={StyleSheet.absoluteFill}>
              {glyph}
            </View>
          );
        })}
      </View>
    );
  }
  AnimatedTabIcon.displayName = `AnimatedTabIcon(${tab})`;
  return AnimatedTabIcon;
}
