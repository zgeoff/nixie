import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import type { SetupReading } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeConnectionError } from './describe-connection-error';
import { useActionID } from './use-action-id';

export interface RegisteredClientProps {
  readonly client: NonNullable<SetupReading['client']>;
}

const facts = css({ display: 'grid', gap: '1', gridTemplateColumns: 'max-content 1fr' });
const term = css({ color: 'textMuted' });

// The registered client: what Google checks it against, and a way to remove it. The secret never comes back from nixie, so only its fingerprint shows.
export function RegisteredClient(props: RegisteredClientProps): ReactNode {
  const client = props.client;

  return (
    <section aria-label="Registered OAuth client">
      <dl className={facts}>
        <dt className={term}>Redirect URI</dt>
        <dd>{client.redirectURI}</dd>
        <dt className={term}>Origin</dt>
        <dd>{client.origin}</dd>
        <dt className={term}>Secret fingerprint</dt>
        <dd>{client.fingerprint}</dd>
      </dl>
      <RemoveClient client={client.client} />
    </section>
  );
}

const row = css({ display: 'flex', flexWrap: 'wrap', gap: '2', marginTop: '2' });

interface RemoveClientProps {
  readonly client: string;
}

function RemoveClient(props: RemoveClientProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const action = useActionID();

  const remove = useMutation({
    mutationFn: () =>
      nixie.client.connections.removeClient({ clientActionID: action.id, client: props.client }),
    onSettled: (_result, error) => {
      action.settle(error);

      return queryClient.invalidateQueries({ queryKey: nixie.queryUtils.connections.key() });
    },
  });

  return (
    <div className={row}>
      <button
        disabled={!isHydrated || remove.isPending}
        onClick={() => {
          remove.mutate();
        }}
        type="button"
      >
        Remove the client
      </button>
      {remove.isError ? <p role="alert">{describeConnectionError(remove.error)}</p> : null}
    </div>
  );
}
