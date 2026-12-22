// Shared building blocks for the organisation screens (Mitgliedschaft, Kasse, Aktionen, Sponsoren,
// Übergabe, Mitgliederbereich): bordered inputs, a progress ring, and skeleton loaders.
import React, { forwardRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '@/context/ThemeContext';
import Skeleton from '@/components/ui/Skeleton';

type FormInputProps = TextInputProps & {
  /** Small label inside the field, above the value (GoFundMe-style). Without it the placeholder carries the meaning. */
  label?: string;
  /** Short unit on the right, e.g. "EUR". */
  suffix?: string;
};

/**
 * Text field: border only, never a filled background; the border turns primary while focused.
 * Drop-in for TextInput: a background colour passed in `style` is ignored on purpose.
 */
export const FormInput = forwardRef<TextInput, FormInputProps>(function FormInput(
  { label, suffix, style, onFocus, onBlur, multiline, placeholderTextColor, ...rest }, ref,
) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const flat = StyleSheet.flatten(style) ?? {};
  // Layout from the caller (flex, width, minHeight, margins) stays; colours and frame are ours.
  const { backgroundColor: _bg, borderColor: _bc, borderWidth: _bw, borderRadius, minHeight, flex, width, minWidth, marginTop, marginBottom, ...textStyle } = flat;
  const frame = {
    borderColor: focused ? colors.primary : colors.border,
    borderRadius: borderRadius ?? 12,
    flex, width, minWidth, marginTop, marginBottom,
  };
  return (
    <View style={[styles.frame, frame, focused && styles.frameFocused]}>
      <View style={styles.inner}>
        {label ? <Text style={[styles.label, { color: focused ? colors.primary : colors.textSecondary }]}>{label}</Text> : null}
        <TextInput
          ref={ref}
          {...rest}
          multiline={multiline}
          placeholderTextColor={placeholderTextColor ?? colors.textTertiary}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          style={[
            styles.input,
            { color: colors.textPrimary },
            label ? styles.inputWithLabel : null,
            multiline ? [styles.multiline, minHeight ? { minHeight: Number(minHeight) } : null] : null,
            textStyle,
            { backgroundColor: 'transparent', borderWidth: 0, paddingHorizontal: 0 },
          ]}
        />
      </View>
      {suffix ? <Text style={[styles.suffix, { color: colors.textSecondary, borderColor: colors.border }]}>{suffix}</Text> : null}
    </View>
  );
});

/** Donut progress ring (GoFundMe-style): primary arc on a light track, optional text in the middle. */
export function ProgressRing({ percent, size = 72, stroke = 9, children }: { percent: number; size?: number; stroke?: number; children?: React.ReactNode }) {
  const { colors } = useTheme();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent));
  const shown = p > 0 && p < 3 ? 3 : p; // a first euro still shows a sliver
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.border} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={colors.primary} strokeWidth={stroke} fill="none"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - shown / 100)} strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {children ? <View style={[StyleSheet.absoluteFill, styles.ringCenter]}>{children}</View> : null}
    </View>
  );
}

/** Placeholder rows for a list screen (avatar + two lines). */
export function ListSkeleton({ rows = 5, avatar = true }: { rows?: number; avatar?: boolean }) {
  return (
    <View style={styles.skelList} accessibilityLabel="Wird geladen" accessible>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={styles.skelRow}>
          {avatar ? <Skeleton width={44} height={44} radius={22} /> : null}
          <View style={styles.skelText}>
            <Skeleton width={`${60 - (i % 3) * 10}%`} height={14} />
            <Skeleton width={`${40 + (i % 2) * 15}%`} height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Placeholder for a detail page: picture, title, a summary card, then text lines. */
export function DetailSkeleton({ image = true }: { image?: boolean }) {
  return (
    <View style={styles.skelDetail} accessibilityLabel="Wird geladen" accessible>
      {image ? <Skeleton width={140} height={140} radius={20} style={styles.skelCenter} /> : null}
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={26} />
      <Skeleton height={96} radius={16} />
      <Skeleton width="100%" height={14} />
      <Skeleton width="92%" height={14} />
      <Skeleton width="70%" height={14} />
    </View>
  );
}

/** Placeholder cards, e.g. for Aktionen or Kasse summaries. */
export function CardSkeleton({ cards = 2, height = 132 }: { cards?: number; height?: number }) {
  return (
    <View style={styles.skelList} accessibilityLabel="Wird geladen" accessible>
      {Array.from({ length: cards }, (_, i) => <Skeleton key={i} height={height} radius={16} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, paddingHorizontal: 14 },
  frameFocused: { borderWidth: 1.5, paddingHorizontal: 13.5 },
  inner: { flex: 1, paddingVertical: 10 },
  label: { fontSize: 12, fontFamily: 'MonaSans-Medium', marginBottom: 2 },
  input: { fontSize: 16, fontFamily: 'MonaSans-Regular', paddingVertical: 2, margin: 0 },
  inputWithLabel: { paddingTop: 0 },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  suffix: { fontSize: 13, fontFamily: 'MonaSans-SemiBold', marginLeft: 8 },
  ringCenter: { alignItems: 'center', justifyContent: 'center' },
  skelList: { gap: 16, paddingVertical: 8 },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  skelText: { flex: 1, gap: 8 },
  skelDetail: { gap: 14, paddingTop: 8 },
  skelCenter: { alignSelf: 'center', marginBottom: 6 },
});
