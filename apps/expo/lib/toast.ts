/**
 * App toasts (sonner-native): stacked, swipe-to-dismiss, spring-animated.
 * Each kind pairs with its haptic, so feedback is never motion alone.
 *
 *   notify.success('Gesendet')
 *   notify.error('Nicht gesendet', { description: 'Bitte später erneut versuchen.' })
 *   notify.promise(send(), { loading: 'Wird gesendet …', success: 'Gesendet', error: 'Fehlgeschlagen' })
 *
 * The <Toaster/> is mounted once by SnackbarProvider (context/SnackbarContext.tsx).
 */
import { toast } from "sonner-native";
import { haptic } from "@/lib/haptics";

type Options = {
  description?: string;
  duration?: number;
  action?: { label: string; onClick: () => void };
  id?: string | number;
};

export const notify = {
  message(title: string, opts?: Options) {
    return toast(title, opts);
  },
  success(title: string, opts?: Options) {
    haptic.success();
    return toast.success(title, opts);
  },
  error(title: string, opts?: Options) {
    haptic.error();
    return toast.error(title, opts);
  },
  warning(title: string, opts?: Options) {
    haptic.warning();
    return toast.warning(title, opts);
  },
  info(title: string, opts?: Options) {
    return toast.info(title, opts);
  },
  /** Spinner → check / alert in the same toast; haptic on the outcome. */
  promise<T>(
    promise: Promise<T>,
    msgs: {
      loading: string;
      success: string | ((value: T) => string);
      error: string | ((err: unknown) => string);
    }
  ) {
    promise.then(
      () => haptic.success(),
      () => haptic.error()
    );
    return toast.promise(promise, {
      loading: msgs.loading,
      success: (v: T) => (typeof msgs.success === "function" ? msgs.success(v) : msgs.success),
      error: (e: unknown) => (typeof msgs.error === "function" ? msgs.error(e) : msgs.error),
    });
  },
  dismiss(id?: string | number) {
    toast.dismiss(id);
  },
};
