import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { SystemSwitch } from '../../system/owners/system-switch.tsx';
import type { MomentPartProps } from './types.ts';

export function MomentSystemSwitch(props: MomentPartProps): ReactNode {
  const moment = props.moment;
  const press = usePress('moments.mark-system', moment);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('moments.read');

  return (
    <>
      <SystemSwitch
        change={async (isSystem) => {
          try {
            await runOperation(press, {
              items: [{ momentID: moment.momentID, version: moment.version }],
              isSystem,
            });
          } finally {
            await queryClient.invalidateQueries({ queryKey: buildOperationKey('moments.read') });
          }
        }}
        isDisabled={isCatchingUp}
        isSystem={moment.isSystem}
      />
      <PressWait press={press} />
    </>
  );
}
