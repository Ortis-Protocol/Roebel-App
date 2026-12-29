import React from 'react';
import type { DimensionValue, StyleProp, ViewStyle } from 'react-native';
import { Bone } from '@/components/skeleton/Skeleton';

interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** Placeholder block for loading states, lit by the app's one skeleton light. */
export default function Skeleton({ width = '100%', height = 16, radius = 8, style }: SkeletonProps) {
  return <Bone width={width} height={height} radius={radius} style={style} />;
}
