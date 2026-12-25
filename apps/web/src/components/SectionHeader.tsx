import { useSuspenseQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { meQuery } from '../lib/queries.ts';
import { AccountMenu } from './AccountMenu.tsx';
import { SyncBadge } from './SyncBadge.tsx';

/**
 * The title bar of the screens in the Tasks section. As wide as the calendar's, since the
 * account menu opens at its right end.
 */
export function SectionHeader({ children }: { children: ReactNode }) {
  // In the cache already: the route's beforeLoad fetched it.
  const me = useSuspenseQuery(meQuery);
  return (
    <header className="flex flex-wrap items-center gap-x-3 px-3 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {/* On a phone the badge gets a line of its own, as on the calendar. */}
      <div className="order-last basis-full lg:order-none lg:basis-auto">
        <SyncBadge />
      </div>
      <AccountMenu user={me.data.user} />
    </header>
  );
}
