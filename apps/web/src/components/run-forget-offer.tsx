import { ORPCError } from '@orpc/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client.ts';

export interface RunForgetOfferProps {
  readonly run: string;
  readonly onClosed: () => void;
}

const offer = css({
  alignItems: 'baseline',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  marginTop: '1',
});

// After the owner forgets a message a code run sent, the offer to forget the run as well: its
// output, its files and every other message that sent one. A nixie with no code feature answers
// UNAVAILABLE, and the offer goes.
export function RunForgetOffer(props: RunForgetOfferProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  const forget = useMutation(
    nixie.queryUtils.files.forgetRun.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.files.key() }),
    }),
  );

  if (forget.error instanceof ORPCError && forget.error.code === 'UNAVAILABLE') {
    return null;
  }

  if (forget.isSuccess) {
    return (
      <p className={offer} role="status">
        The code run is forgotten, with its output and files.
      </p>
    );
  }

  return (
    <div aria-label="Forget the code run" className={offer} role="group">
      <span>
        A code run sent this message. Forget the run as well? Its output, its files and every
        message that sent one go for good.
      </span>
      <button
        disabled={forget.isPending}
        onClick={() => {
          forget.mutate({ run: props.run });
        }}
        type="button"
      >
        Forget the code run
      </button>
      <button disabled={forget.isPending} onClick={props.onClosed} type="button">
        Keep the run
      </button>
      {forget.isError ? (
        <p role="alert">The forget did not finish. {describeCallError(forget.error)}</p>
      ) : null}
    </div>
  );
}
