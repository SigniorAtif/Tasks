import { createContext, use } from 'react';
import type { ToastMessage } from './Toast.tsx';

/** Shows a toast over whatever screen is open. The root layout provides it. */
export const ToastContext = createContext<(message: ToastMessage) => void>(() => {});

/**
 * `toast({ text, action })`. The message outlives the screen that sent it, so Undo is
 * still there after a save has gone on to another screen.
 */
export const useToast = () => use(ToastContext);
