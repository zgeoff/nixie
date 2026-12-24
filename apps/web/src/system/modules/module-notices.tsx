import { CatchBoundary } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from './use-web-modules.ts';

// The line of each module that has one. A module whose line throws loses that line alone.
export function ModuleNotices(): ReactNode {
  const modules = useWebModules();

  return modules.map((module) =>
    module.Notice === undefined ? null : (
      <CatchBoundary errorComponent={() => null} getResetKey={() => module.name} key={module.name}>
        <module.Notice />
      </CatchBoundary>
    ),
  );
}
