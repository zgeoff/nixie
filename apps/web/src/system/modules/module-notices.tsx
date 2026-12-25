import { CatchBoundary, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from './use-web-modules.ts';

// A line that threw would look the same as nothing to say, so each page tries it again.
export function ModuleNotices(): ReactNode {
  const modules = useWebModules();
  const path = useLocation({ select: (location) => location.pathname });

  return modules.map((module) =>
    module.Notice === undefined ? null : (
      <CatchBoundary errorComponent={() => null} getResetKey={() => path} key={module.name}>
        <module.Notice />
      </CatchBoundary>
    ),
  );
}
