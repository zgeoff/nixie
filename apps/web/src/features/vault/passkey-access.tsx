import { Stack } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { use, useEffect, useEffectEvent } from 'react';
import { PasskeyStepContext } from '../../system/passkeys/passkey-step-context.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import { LockChangeStatus } from './lock-change-status.tsx';
import { PasskeyAccessForm } from './passkey-access-form.tsx';
import type { LockView, NamedPasskey } from './types.ts';
import { useLockChange } from './use-lock-change.ts';

interface PasskeyAccessProps {
  readonly passkey: NamedPasskey;
  readonly view: LockView;
}

// The step after a passkey is added: lets it open your locked secrets too.
export function PasskeyAccess(props: PasskeyAccessProps): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildLockViewQuery(nixie));
  const lockChange = useLockChange();
  const change = lockChange.change;
  const noteStepDone = useEffectEvent(use(PasskeyStepContext));

  useEffect(() => {
    if (change.isSuccess) {
      noteStepDone();
    }
  }, [change.isSuccess]);

  return change.isSuccess ? (
    <p role="status">{props.passkey.name} opens your locked secrets now.</p>
  ) : (
    <Stack>
      <PasskeyAccessForm
        lockChange={lockChange}
        passkey={props.passkey}
        view={lock.data?.lock ?? props.view}
      />
      <LockChangeStatus error={change.error} press={lockChange.press} />
    </Stack>
  );
}
