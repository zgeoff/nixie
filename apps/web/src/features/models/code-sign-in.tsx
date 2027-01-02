import { CopyValue, Loading, Stack, TextLink, errorWordsStyles } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownConnection, ShownProvider } from './types.ts';

interface CodeSignInProps {
  readonly provider: Pick<ShownProvider, 'name'>;
  readonly connectionID: string;

  // undefined until nixie lists the account
  readonly account: ShownConnection | undefined;
}

export function CodeSignIn(props: CodeSignInProps): ReactNode {
  const nixie = useNixieClient();
  const provider = props.provider;

  // Dropped from memory once the code no longer shows.
  const read = useQuery({
    ...buildOperationQuery(nixie, 'models.read-sign-in', { connectionID: props.connectionID }),
    gcTime: 0,
  });

  const waiting = read.data ?? null;
  const reason = props.account?.signIn?.reason ?? '';

  return (
    <Stack aria-label={`Sign in to ${provider.name}`} gap="tight" role="group">
      {waiting === null && !read.isError ? (
        <Loading>{`Asking ${provider.name} for a code…`}</Loading>
      ) : null}
      {waiting === null ? null : (
        <>
          <p>
            Open{' '}
            <TextLink href={waiting.address} rel="noreferrer noopener" target="_blank">
              {waiting.address}
            </TextLink>{' '}
            and type this code. It expires <ShownTime atMs={waiting.endsAtMs} />.
          </p>
          <CopyValue label="Code" value={waiting.code} />
        </>
      )}
      {reason === '' ? null : (
        <p className={errorWordsStyles} role="alert">
          {reason}
        </p>
      )}
      <ReadProblem read={read}>The code did not load.</ReadProblem>
    </Stack>
  );
}
