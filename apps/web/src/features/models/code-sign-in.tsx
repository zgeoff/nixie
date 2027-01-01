import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownProvider } from './types.ts';

export interface CodeSignInProps {
  readonly provider: ShownProvider;
}

// Signs in with a code that the user types on the provider's own page. The live stream reads the
// page again when the code comes and when the sign-in ends.
export function CodeSignIn(props: CodeSignInProps): ReactNode {
  const provider = props.provider;
  const signIn = provider.signIn;
  const press = usePress('models.connect', provider);
  const queryClient = useQueryClient();

  const connect = useMutation({
    mutationFn: () => runOperation(press, { provider: provider.id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('models.read') }),
  });

  const isWaiting = signIn?.state === 'waiting';

  return (
    <>
      {isWaiting ? (
        <WaitingCode provider={provider} reason={signIn.reason} />
      ) : (
        <Pressable
          kind={provider.state === 'connected' ? 'plain' : 'pink'}
          size="small"
          aria-description={provider.name}
          label={connect.isPending ? 'Connecting…' : pickLabel(provider)}
          disabled={connect.isPending}
          onClick={() => {
            connect.mutate();
          }}
        />
      )}
      {signIn?.state === 'failed' ? (
        <p role="alert">The sign-in did not finish. {signIn.reason}</p>
      ) : null}
      <PressWait press={press} />
      {connect.isError ? (
        <p role="alert">{describePressError('The sign-in did not start.', connect.error)}</p>
      ) : null}
    </>
  );
}

interface WaitingCodeProps {
  readonly provider: ShownProvider;

  // What keeps nixie from the provider now, such as a rule.
  readonly reason: string | null;
}

const shownCode = css({
  fontFamily: 'mono',
  fontSize: '2xl',
  userSelect: 'all',
  width: 'fit-content',
  maxWidth: 'full',
  letterSpacing: '0.08em',
  paddingInline: '3',
  paddingBlock: '1',
  borderRadius: 'panelField',
  backgroundColor: 'bright.yellow',
  color: 'text.onBright',
});

function WaitingCode(props: WaitingCodeProps): ReactNode {
  const nixie = useNixieClient();

  // Dropped from memory once the code no longer shows.
  const read = useQuery({
    ...buildOperationQuery(nixie, 'models.read-sign-in', { provider: props.provider.id }),
    gcTime: 0,
  });

  const waiting = read.data ?? null;

  return (
    <div aria-label={`Sign in to ${props.provider.name}`} className={pageStyles.stack} role="group">
      {waiting === null && !read.isError ? (
        <p role="status">Asking {props.provider.name} for a code…</p>
      ) : null}
      {waiting === null ? null : (
        <>
          <p>
            Open{' '}
            <a
              className={pageStyles.link}
              href={waiting.address}
              rel="noreferrer noopener"
              target="_blank"
            >
              {waiting.address}
            </a>{' '}
            and type this code there.
          </p>
          <code className={shownCode}>{waiting.code}</code>
          <p className={pageStyles.muted}>
            This code expires <ShownTime atMs={waiting.endsAtMs} />. Once you sign in, nixie
            connects automatically.
          </p>
        </>
      )}
      {props.reason === null ? null : <p role="alert">{props.reason}</p>}
      {read.isError ? (
        <div className={pageStyles.actions}>
          <p role="alert">The code did not load. {describeRequestError(read.error)}</p>
          <Pressable
            label="Load the code again"
            kind="plain"
            size="small"
            disabled={read.isFetching}
            onClick={() => {
              void read.refetch();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function pickLabel(provider: ShownProvider): string {
  return provider.state === 'connected' ? 'Sign in again' : 'Connect';
}
