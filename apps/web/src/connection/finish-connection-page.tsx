import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { writeWithPasskey } from '../passkey/write-with-passkey';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeSignInError } from './describe-sign-in-error';
import { hashConsentState } from './hash-consent-state';
import { readSignInReturn } from './read-sign-in-return';

// Finishes the sign-in of a new connection that the return route could not finish without a tap. The
// state and the code wait in the fragment of this address, and nothing sends them anywhere until the
// tap is given.
export function FinishConnectionPage(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const isHydrated = useIsHydrated();
  const pending = isHydrated ? readSignInReturn(globalThis.location.hash) : null;

  const finish = useMutation({
    mutationFn: async () => {
      const waiting = readSignInReturn(globalThis.location.hash);

      if (waiting === null) {
        throw new Error('no sign-in waits for a tap');
      }

      const target = await hashConsentState(waiting.state);

      return writeWithPasskey(
        nixie.client,
        { kind: 'admin', action: 'finish_connection_sign_in', target },
        (passkey) =>
          nixie.client.connections.finishConsent({
            state: waiting.state,
            code: waiting.code,
            error: null,
            ...(passkey === undefined ? {} : { passkey }),
          }),
      );
    },
    onSuccess: async (finished) => {
      globalThis.history.replaceState(null, '', globalThis.location.pathname);

      await queryClient.invalidateQueries({ queryKey: nixie.queryUtils.connections.key() });

      await navigate({
        to: '/settings/connections/$connection',
        params: { connection: finished.connection },
      });
    },
  });

  if (isHydrated && pending === null) {
    return (
      <section aria-label="Finish connecting">
        <h1>No sign-in is waiting</h1>
        <p>Connect the account again from the connections page.</p>
      </section>
    );
  }

  return (
    <section aria-label="Finish connecting">
      <h1>Finish connecting the account</h1>
      <p>Tap your passkey to add this account as a connection nixie can use.</p>
      <button
        disabled={!isHydrated || finish.isPending}
        onClick={() => {
          finish.mutate();
        }}
        type="button"
      >
        Finish connecting
      </button>
      {finish.isError ? <p role="alert">{describeSignInError(finish.error)}</p> : null}
    </section>
  );
}
