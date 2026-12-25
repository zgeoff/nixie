import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use, useEffect } from 'react';
import invariant from 'tiny-invariant';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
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
  const to = finished?.kind === 'finished' ? finished.to : null;

  useEffect(() => {
    if (to !== null) {
      void navigate({ href: to, replace: true });
    }
  }, [navigate, to]);

  const refusal = finished?.kind === 'refused' ? finished.reason : null;
  const canTryAgain = finishing.isError || refusal === 'try-again';

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Finish signing in</h1>
      {finishing.isPending || to !== null ? (
        <p className={pageStyles.muted}>Finishing the sign-in…</p>
      ) : null}
      {refusal === null ? null : <p role="alert">{describeSignInRefusal(refusal)}</p>}
      {finishing.isError ? (
        <p role="alert">The sign-in did not finish. {describeRequestError(finishing.error)}</p>
      ) : null}
      {canTryAgain ? (
        <button
          className={pageStyles.button}
          disabled={finishing.isFetching}
          onClick={() => {
            void finishing.refetch();
          }}
          type="button"
        >
          Try again
        </button>
      ) : null}
      {refusal === null || canTryAgain ? null : (
        <Link className={pageStyles.link} to="/">
          Go to the first page
        </Link>
      )}
    </main>
  );
}
