import { Loading, Page, PageHeader, ReadFailure } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use, useEffect } from 'react';
import invariant from 'tiny-invariant';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { PressLink } from '../links/press-link.ts';
import { describeSignInRefusal } from './describe-sign-in-refusal.ts';
import { SignInFinishContext } from './sign-in-finish-context.ts';

// Finishes the sign-in that you came back from, then opens the page that you started it on.
export function FinishSignInPage(): ReactNode {
  const finishSignIn = use(SignInFinishContext);

  invariant(finishSignIn, 'render inside the app, which provides the sign-in to finish');

  const navigate = useNavigate();

  const finishing = useQuery({
    queryKey: ['finished-sign-in'],
    queryFn: finishSignIn,
    networkMode: 'always',
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const finished = finishing.data;
  const fallback = finished === null ? '/' : null;
  const to = finished?.kind === 'finished' ? finished.to : fallback;

  useEffect(() => {
    if (to !== null) {
      void navigate({ href: to, replace: true });
    }
  }, [navigate, to]);

  const refusal = finished?.kind === 'refused' ? finished.reason : null;
  const isFinishing = finishing.isPending || finishing.isFetching || to !== null;
  const canRetry = finishing.isError || refusal === 'try-again';

  const problem =
    finishing.isError || refusal === null
      ? `The sign-in did not finish. ${describeRequestError(finishing.error)}`
      : describeSignInRefusal(refusal);

  return (
    <Page>
      <PageHeader title="Finish signing in" />
      {isFinishing ? <Loading>Finishing the sign-in…</Loading> : null}
      {!isFinishing && canRetry ? (
        <ReadFailure
          onRetry={() => {
            void finishing.refetch();
          }}
        >
          {problem}
        </ReadFailure>
      ) : null}
      {isFinishing || canRetry ? null : (
        <>
          <p role="alert">{problem}</p>
          <div>
            <PressLink arrow kind="plain" label="Go to the first page" size="medium" to="/" />
          </div>
        </>
      )}
    </Page>
  );
}
