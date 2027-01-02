import { Disclosure, Empty, List, Loading, Pressable, Section } from '@heynixie/design-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { buildPasskeysQuery } from '../../system/passkeys/build-passkeys-query.ts';
import type { AddWithPasskey } from '../../system/passkeys/types.ts';
import { writePasskeyAdd } from '../../system/passkeys/write-passkey-add.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PasskeyRow } from './passkey-row.tsx';

export function PasskeyList(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const query = buildPasskeysQuery(nixie);
  const listed = useQuery(query);
  const passkeys = listed.data ?? [];
  const live = passkeys.filter((passkey) => passkey.endedAtMs === null);
  const removed = passkeys.filter((passkey) => passkey.endedAtMs !== null);

  const addWithPasskey: AddWithPasskey = (label, waitForPress) =>
    writePasskeyAdd(nixie, { label, waitForPress });

  const add = useMutation({
    mutationFn: () =>
      nixie.passkeys.request({
        code: null,
        label: null,
        ...(live.length === 0 ? {} : { addWithPasskey }),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.queryKey }),
  });

  return (
    <>
      {listed.isPending ? <Loading>Loading the passkeys…</Loading> : null}
      <ReadProblem read={listed}>The passkeys did not load.</ReadProblem>
      {listed.data === undefined ? null : (
        <Section
          actions={
            <Pressable
              aria-haspopup="dialog"
              icon="add"
              kind="sky"
              label="Add a passkey"
              onClick={() => {
                add.mutate();
              }}
              size="medium"
            />
          }
          detail={live.length}
          title="Active"
        >
          {add.data === 'added' ? <p role="status">The passkey was added.</p> : null}
          {live.length === 0 ? (
            <Empty>
              {removed.length === 0 ? 'You have no passkey yet.' : 'You have no active passkeys.'}
            </Empty>
          ) : (
            <List aria-label="Passkeys">
              {live.map((passkey) => (
                <PasskeyRow isLast={live.length === 1} key={passkey.passkeyID} passkey={passkey} />
              ))}
            </List>
          )}
        </Section>
      )}
      {removed.length === 0 ? null : (
        <Disclosure detail={removed.length} label="Removed passkeys">
          <List aria-label="Removed passkeys">
            {removed.map((passkey) => (
              <PasskeyRow isLast={false} key={passkey.passkeyID} passkey={passkey} />
            ))}
          </List>
        </Disclosure>
      )}
    </>
  );
}
