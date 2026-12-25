import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Link, Outlet, useMatches } from '@tanstack/react-router';
import { useState } from 'react';
import { type Section, SectionTabs } from '../components/SectionTabs.tsx';
import { Toast, type ToastMessage } from '../components/Toast.tsx';
import { ToastContext } from '../components/toast-context.ts';

/** What every route receives in `context` (see src/router.ts). */
export interface RouterContext {
  queryClient: QueryClient;
}

declare module '@tanstack/react-router' {
  // Fixed facts a route declares about itself, read here through useMatches().
  interface StaticDataRouteOption {
    /**
     * The screen belongs to a section: it gets the section tabs, fills the window (up to a
     * wide column on a desktop) and scrolls inside itself, like the calendar. Without it, a
     * screen gets a phone-width centred column and the page scrolls, like /login and the forms.
     */
    section?: Section;
  }
}

// The root route wraps every screen, padded clear of the notch, the gesture
// bar and (in landscape) the side cut-outs when installed full-screen.
export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFound,
});

function RootLayout() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const section = useMatches({
    select: (matches) => matches.findLast((m) => m.staticData.section)?.staticData.section,
  });
  return (
    <ToastContext value={setToast}>
      <Layout section={section} />
      <Toast message={toast} onDismiss={() => setToast(null)} aboveTabs={section !== undefined} />
    </ToastContext>
  );
}

function Layout({ section }: { section: Section | undefined }) {
  if (section !== undefined) {
    // Exactly the window's height (dvh: the height left by the phone's
    // browser bars), so the calendar grid can take what's left under its
    // title bar and scroll inside itself. The tabs come first in the page, so a keyboard and
    // a screen reader meet them in one place, and are drawn at the bottom on a phone.
    return (
      <div className="mx-auto flex h-dvh w-full max-w-6xl flex-col-reverse pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] lg:flex-row">
        <SectionTabs current={section} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Outlet />
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-[max(env(safe-area-inset-top),1.5rem)] pb-[max(env(safe-area-inset-bottom),1.5rem)]">
      <Outlet />
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <Link to="/" className="font-medium text-indigo-600 underline dark:text-indigo-400">
        Go home
      </Link>
    </div>
  );
}
