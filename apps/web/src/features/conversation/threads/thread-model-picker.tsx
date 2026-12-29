import type { ReactNode } from 'react';
import type { ThreadModelPickerProps } from '../../../system/modules/types.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';

export function ThreadModelPicker(props: ThreadModelPickerProps): ReactNode {
  const Picker = useWebModules().find(
    (module) => module.ThreadModelPicker !== undefined,
  )?.ThreadModelPicker;

  return Picker === undefined ? null : <Picker {...props} />;
}
