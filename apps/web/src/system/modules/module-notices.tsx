import { CatchBoundary, useLocation } from '@tanstack/react-router';
import { use } from 'react';
import type { ReactNode } from 'react';
import { collectOrderedNotices } from './collect-ordered-notices.ts';
import { NoticeOrderContext } from './notice-order-context.ts';
import { useWebModules } from './use-web-modules.ts';

// A line that threw would look the same as nothing to say, so each page tries it again.
export function ModuleNotices(): ReactNode {
  const modules = collectOrderedNotices(useWebModules(), use(NoticeOrderContext));
  const path = useLocation({ select: (location) => location.pathname });

  return modules.map((module) =>
    module.Notice === undefined ? null : (
      <CatchBoundary errorComponent={() => null} getResetKey={() => path} key={module.name}>
        <module.Notice />
      </CatchBoundary>
    ),
  );
}
