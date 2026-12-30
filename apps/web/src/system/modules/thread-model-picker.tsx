import type { ReactNode } from 'react';
import type { ThreadModelPickerProps } from './types.ts';
import { useWebModules } from './use-web-modules.ts';

export interface ModulePickerProps extends ThreadModelPickerProps {
  // stands in when no module offers a picker
  readonly fallback?: ReactNode;
}

export function ThreadModelPicker(props: ModulePickerProps): ReactNode {
  const { fallback = null, ...pickerProps } = props;

  const Picker = useWebModules().find(
    (module) => module.ThreadModelPicker !== undefined,
  )?.ThreadModelPicker;

  return Picker === undefined ? fallback : <Picker {...pickerProps} />;
}
