import { CatchBoundary } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from '../modules/use-web-modules.ts';

// What each module says under a forget that is done. The forget is over, so a line that throws only
// leaves itself out.
export function AfterForgetLines(): ReactNode {
  return useWebModules().map((module) =>
    module.AfterForget === undefined ? null : (
      <CatchBoundary errorComponent={() => null} getResetKey={() => module.name} key={module.name}>
        <module.AfterForget />
      </CatchBoundary>
    ),
  );
}
