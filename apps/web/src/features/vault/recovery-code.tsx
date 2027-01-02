import { CodeBlock, Notice, Stack } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import type { ConfirmedCode } from './types.ts';

export interface RecoveryCodeProps {
  readonly code: ConfirmedCode;
}

// Shows a new recovery code, until another tab makes a newer one, so that this one opens nothing.
export function RecoveryCode(props: RecoveryCodeProps): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildLockViewQuery(nixie));
  const shown = useRef<HTMLDivElement>(null);

  // The code opens below the entry you locked, which on a phone is past the end of the screen.
  useEffect(() => {
    shown.current?.scrollIntoView({ block: 'center' });
  }, [props.code.text]);

  if (lock.data?.lock?.recoveryCopy !== props.code.view.recoveryCopy) {
    return (
      <div role="alert">
        <Notice tone="yellow">
          The recovery code that this page showed was replaced, so it opens nothing now. Use the
          newer one.
        </Notice>
      </div>
    );
  }

  return (
    <div ref={shown}>
      <Notice title="Your recovery code" tone="pink">
        <Stack gap="tight">
          <p>
            Write it down now and keep it away from this device. nixie shows it once. If you lose
            every passkey and this code, whatever is locked stays locked for good.
          </p>
          <CodeBlock label="Recovery code">{props.code.text}</CodeBlock>
        </Stack>
      </Notice>
    </div>
  );
}
