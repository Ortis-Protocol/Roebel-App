/**
 * Confirmation Drawer Component
 *
 * Reusable bottom sheet drawer for confirmation dialogs
 * Replaces native Alert.alert() for better UX
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import BottomDrawer from './BottomDrawer';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/context/ThemeContext';

export type ConfirmationVariant = 'info' | 'warning' | 'success' | 'destructive';

interface ConfirmationDrawerProps {
  visible: boolean;
  title: string;
  message: string;
  variant?: ConfirmationVariant;
  icon?: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isLoading?: boolean;
}

export default function ConfirmationDrawer({
  visible,
  title,
  message,
  variant = 'info',
  icon,
  confirmText = 'Bestätigen',
  cancelText = 'Abbrechen',
  onConfirm,
  onCancel,
  isLoading = false,
}: ConfirmationDrawerProps) {
  const { colors } = useTheme();

  const getVariantStyles = () => {
    switch (variant) {
      case 'success':
        return {
          icon: icon || '✓',
          iconColor: colors.success,
          iconBg: colors.successBackground,
        };
      case 'warning':
        return {
          icon: icon || '⚠',
          iconColor: colors.warning,
          iconBg: '#FFFBEB',
        };
      case 'destructive':
        return {
          icon: icon || '✕',
          iconColor: colors.error,
          iconBg: colors.errorBackground,
        };
      default: // info
        return {
          icon: icon || 'ℹ',
          iconColor: colors.primary,
          iconBg: colors.primaryLight,
        };
    }
  };

  const variantStyles = getVariantStyles();

  return (
    <BottomDrawer visible={visible} onClose={onCancel} snapPoint={0.45}>
      <View style={styles.container}>
        {/* Icon */}
        <View style={[styles.iconContainer, { backgroundColor: variantStyles.iconBg }]}>
          <Text style={[styles.icon, { color: variantStyles.iconColor }]}>
            {variantStyles.icon}
          </Text>
        </View>

        {/* Title */}
        <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>

        {/* Message */}
        <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text>

        {/* Buttons */}
        <View style={styles.buttonContainer}>
          {/* Confirm Button */}
          <Button
            title={confirmText}
            variant={variant === 'destructive' ? 'destructive' : 'primary'}
            status={isLoading ? 'loading' : 'idle'}
            haptic={variant === 'destructive' ? 'medium' : 'light'}
            onPress={onConfirm}
          />

          {/* Cancel Button */}
          <Button
            title={cancelText}
            variant="secondary"
            disabled={isLoading}
            onPress={onCancel}
          />
        </View>
      </View>
    </BottomDrawer>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingTop: 8,
  },
  iconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  icon: {
    fontSize: 28,
    fontFamily: 'MonaSans-SemiBold',
  },
  title: {
    fontSize: 20,
    fontFamily: 'MonaSans-Medium',
    marginBottom: 12,
    textAlign: 'center',
  },
  message: {
    fontSize: 15,
    fontFamily: 'MonaSans-Regular',
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 28,
    paddingHorizontal: 8,
  },
  buttonContainer: {
    width: '100%',
    gap: 12,
  },
});
