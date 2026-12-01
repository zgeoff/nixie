import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { formatConnectionStatus } from '../connection/format-connection-status';
import { routeDataStaleTimeMs } from '../conversation/read-route-session';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { writeAfterPasskey } from '../place/write-after-passkey';
import { css } from '../styled-system/css';
import type { ListedConnection } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeAdminError } from './describe-admin-error';

// Turn a connection off without forgetting it, and on again. Off keeps its grant, so on needs no
// new consent. A forgotten connection has no switch.
export function ConnectionSwitches(): ReactNode {
  const nixie = useNixieClient();

  const list = useQuery({
    ...nixie.queryUtils.connections.list.queryOptions(),
    staleTime: routeDataStaleTimeMs,
  });

  if (list.isError) {
    return <p role="alert">The connections did not load. Reload to try again.</p>;
  }

  if (!list.isSuccess) {
    return <p>Reading the connections…</p>;
  }

  const live = list.data.filter((connection) => connection.status !== 'forgotten');

  if (live.length === 0) {
    return <p>No account is connected.</p>;
  }

  return (
    <ul aria-label="Connection switches">
      {live.map((connection) => (
        <ConnectionSwitch connection={connection} key={connection.connection} />
      ))}
    </ul>
  );
}

interface ConnectionSwitchProps {
  readonly connection: ListedConnection;
}

function ConnectionSwitch(props: ConnectionSwitchProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const short = props.connection.connection;
  const isOff = props.connection.status === 'disconnected';

  const change = useMutation({
    mutationFn: () =>
      isOff
        ? writeAfterPasskey(
            nixie.client,
            { kind: 'admin', action: 'turn_connection_on', target: short },
            (passkey) =>
              nixie.client.connections.turnOn({
                connection: short,
                ...(passkey === undefined ? {} : { passkey }),
              }),
          )
        : writeAfterPasskey(
            nixie.client,
            { kind: 'admin', action: 'turn_connection_off', target: short },
            (passkey) =>
              nixie.client.connections.turnOff({
                connection: short,
                ...(passkey === undefined ? {} : { passkey }),
              }),
          ),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: nixie.queryUtils.connections.key() }),
  });

  const name = props.connection.label ?? 'Connection';

  const row = css({
    alignItems: 'center',
    borderBottomWidth: '1px',
    display: 'flex',
    gap: '3',
    justifyContent: 'space-between',
    paddingBlock: '2',
  });

  const meta = css({ color: 'textMuted', fontSize: 'sm' });
  const link = css({ color: 'link', textDecoration: 'underline' });

  return (
    <li>
      <div className={row}>
        <div>
          <Link
            className={link}
            params={{ connection: short }}
            to="/settings/connections/$connection"
          >
            {name}
          </Link>
          <p className={meta}>{formatConnectionStatus(props.connection)}</p>
        </div>
        <button
          aria-label={`${isOff ? 'Turn on' : 'Turn off'} ${name}`}
          disabled={!isHydrated || change.isPending}
          onClick={() => {
            change.mutate();
          }}
          type="button"
        >
          {isOff ? 'Turn on' : 'Turn off'}
        </button>
      </div>
      {change.isError ? <p role="alert">{describeAdminError(change.error)}</p> : null}
    </li>
  );
}
