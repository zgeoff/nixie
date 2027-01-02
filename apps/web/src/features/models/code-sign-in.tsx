import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownConnection, ShownProvider } from './types.ts';

interface CodeSignInProps {
  readonly provider: ShownProvider;
  readonly account: ShownConnection;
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

export function CodeSignIn(props: CodeSignInProps): ReactNode {
  const nixie = useNixieClient();

  // Dropped from memory once the code no longer shows.
  const read = useQuery({
    ...buildOperationQuery(nixie, 'models.read-sign-in', {
      connectionID: props.account.connectionID,
    }),
    gcTime: 0,
  });

  const waiting = read.data ?? null;
  const reason = props.account.signIn?.reason ?? '';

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
      {reason === '' ? null : <p role="alert">{reason}</p>}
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
