import { Empty, List, Loading, Section } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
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
      {listed.isPending ? <Loading>Loading the browsers…</Loading> : null}
      <ReadProblem read={listed}>The browsers did not load.</ReadProblem>
      {ended === null ? null : <p role="status">{describeSignedOut(ended)}</p>}
      {listed.data === undefined ? null : (
        <Section
          detail={sessions.length}
          title={listed.isError ? 'Last known devices' : 'Signed in'}
        >
          {sessions.length === 0 ? (
            <Empty>No devices are signed in.</Empty>
          ) : (
            <List aria-label="Browsers">
              {sessions.map((session) => (
                <BrowserRow
                  key={session.sessionID}
                  names={names}
                  onSignedOut={setEnded}
                  session={session}
                  sessions={sessions}
                />
              ))}
            </List>
          )}
        </Section>
      )}
    </>
  );
}
