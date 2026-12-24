import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { BrowserRow } from './browser-row.tsx';
import { buildSessionNames } from './build-session-names.ts';
import { describeSignedOut } from './describe-sign-out.ts';

// The browsers signed in to nixie, the one in use first.
export function BrowserList(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'devices.list', {}));

  // stays once the row it came from is gone
  const [ended, setEnded] = useState<readonly (string | null)[] | null>(null);
  const sessions = listed.data ?? [];
  const names = buildSessionNames(sessions);

  return (
    <>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the browsers…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The browsers did not load. {describeCallError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      <ul aria-label="Browsers" className={pageStyles.list}>
        {[
          ...sessions.filter((session) => session.isThisOne),
          ...sessions.filter((session) => !session.isThisOne),
        ].map((session) => (
          <BrowserRow
            key={session.sessionID}
            names={names}
            onSignedOut={setEnded}
            session={session}
            sessions={sessions}
          />
        ))}
      </ul>
      {ended === null ? null : <p role="status">{describeSignedOut(ended)}</p>}
    </>
  );
}
