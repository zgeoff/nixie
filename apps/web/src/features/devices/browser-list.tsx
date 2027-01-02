import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { BrowserRow } from './browser-row.tsx';
import { buildSessionNames } from './build-session-names.ts';
import { describeSignedOut } from './describe-signed-out.ts';

// The browsers signed in to nixie, this one first.
export function BrowserList(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'devices.list', {}));

  // stays once the row it came from is gone
  const [ended, setEnded] = useState<readonly (string | null)[] | null>(null);

  const sessions = (listed.data ?? []).toSorted(
    (left, right) => Number(right.isThisOne) - Number(left.isThisOne),
  );

  const names = buildSessionNames(sessions);

  return (
    <>
      {listed.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the browsers…
        </p>
      ) : null}
      {listed.isError ? (
        <p role="alert">
          The browsers did not load. {describeRequestError(listed.error)}{' '}
          <Pressable
            kind="plain"
            size="medium"
            label="Load them again"
            disabled={listed.isFetching}
            onClick={() => {
              void listed.refetch();
            }}
          />
        </p>
      ) : null}
      {ended === null ? null : <p role="status">{describeSignedOut(ended)}</p>}
      {listed.data === undefined ? null : (
        <ListHeading
          title={listed.isError ? 'Last known devices' : 'Signed in'}
          detail={sessions.length}
        />
      )}
      {listed.isSuccess && sessions.length === 0 ? <p>No devices are signed in.</p> : null}
      {listed.data === undefined ? null : (
        <ul aria-label="Browsers" className={pageStyles.list}>
          {sessions.map((session) => (
            <BrowserRow
              key={session.sessionID}
              names={names}
              onSignedOut={setEnded}
              session={session}
              sessions={sessions}
            />
          ))}
        </ul>
      )}
    </>
  );
}
