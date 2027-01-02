import type { ReactNode } from 'react';
import type { AccountPickerProps } from './types.ts';
import { useWebModules } from './use-web-modules.ts';

export function AccountPicker(props: AccountPickerProps): ReactNode {
  const View = useWebModules().find((module) => module.AccountPicker !== undefined)?.AccountPicker;

  return View === undefined ? null : <View {...props} />;
}
