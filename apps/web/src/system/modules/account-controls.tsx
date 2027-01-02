import type { ReactNode } from 'react';
import type { AccountControlsProps } from './types.ts';
import { useWebModules } from './use-web-modules.ts';

export function AccountControls(props: AccountControlsProps): ReactNode {
  const View = useWebModules().find(
    (module) => module.AccountControls !== undefined,
  )?.AccountControls;

  return View === undefined ? null : <View {...props} />;
}
