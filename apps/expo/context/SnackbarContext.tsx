import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Toaster } from 'sonner-native';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { notify } from '@/lib/toast';

/**
 * App-wide toasts. `useSnackbar().showSnackbar(...)` keeps its old API but now
 * renders sonner-native toasts: stacked, swipe to dismiss, spring motion,
 * icon per kind. New code can call `notify.*` from lib/toast directly.
 *
 * Ortis look: flat card with a 1 px border, no shadow; top of the screen so
 * it never collides with the tab bar or an open sheet.
 */
type SnackbarConfig = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
  /** Icon + haptic. Default: plain message. */
  kind?: 'message' | 'success' | 'error' | 'warning' | 'info';
  description?: string;
};

type SnackbarContextValue = {
  showSnackbar: (config: SnackbarConfig) => void;
  hideSnackbar: () => void;
};

const SnackbarContext = createContext<SnackbarContextValue | undefined>(undefined);

export function SnackbarProvider({ children }: { children: React.ReactNode }) {
  const { colors, isDark } = useTheme();

  const showSnackbar = useCallback((c: SnackbarConfig) => {
    const opts = {
      description: c.description,
      duration: c.duration && c.duration > 0 ? c.duration : c.duration === 0 ? Infinity : 4000,
      action:
        c.actionLabel && c.onAction ? { label: c.actionLabel, onClick: c.onAction } : undefined,
    };
    notify[c.kind ?? 'message'](c.message, opts);
  }, []);

  const hideSnackbar = useCallback(() => notify.dismiss(), []);

  const value = useMemo<SnackbarContextValue>(
    () => ({ showSnackbar, hideSnackbar }),
    [showSnackbar, hideSnackbar]
  );

  return (
    <SnackbarContext.Provider value={value}>
      {children}
      <Toaster
        position="top-center"
        theme={isDark ? 'dark' : 'light'}
        visibleToasts={3}
        swipeToDismissDirection="up"
        toastOptions={{
          style: {
            backgroundColor: colors.sheet,
            borderColor: colors.border,
            borderWidth: StyleSheet.hairlineWidth,
            borderRadius: 16,
            shadowOpacity: 0,
            elevation: 0,
          },
          titleStyle: { fontFamily: fontFamily.semiBold, fontSize: 15, color: colors.textPrimary },
          descriptionStyle: { fontFamily: fontFamily.regular, fontSize: 13, color: colors.textSecondary },
          actionButtonStyle: { backgroundColor: colors.primary, borderRadius: 10 },
          actionButtonTextStyle: { fontFamily: fontFamily.semiBold, color: colors.onPrimary },
        }}
      />
    </SnackbarContext.Provider>
  );
}

export function useSnackbar(): SnackbarContextValue {
  const ctx = useContext(SnackbarContext);
  if (!ctx) throw new Error('useSnackbar must be used within SnackbarProvider');
  return ctx;
}
