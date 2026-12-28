import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import type { SourceControlProps } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickField } from '../../system/utils/pick-field.ts';

export function ForgetRun(props: SourceControlProps): ReactNode {
  const [state, setState] = useState<'closed' | 'asking'>('closed');
  const isCatchingUp = useCatchingUp(props.shownBy);
  const run = props.subject.id;
  const client = useQueryClient();

  // The retained result can reopen in this session after the run itself is gone.
  const queryKey = ['forgotten-run', run];
  const forgotten = useQuery<boolean>({ queryKey, enabled: false, gcTime: Infinity });

  // A later action can cite the run too. Only its own result identifies it as the run to forget.
  if (
    props.shownBy === 'kernel.result' &&
    (pickField(props.result, 'kind') !== 'ran' || pickField(props.result, 'run') !== run)
  ) {
    return null;
  }

  if (forgotten.data === true) {
    return (
      <>
        <p role="status">Run forgotten.</p>
        <AfterForgetLines />
      </>
    );
  }

  if (state === 'asking') {
    return (
      <ForgetConfirmation
        subject={props.subject}
        call={{ operation: 'code.forget', input: { run } }}
        label="Forget run"
        question="Forget this run and its private output files? Saved files and tool results stay."
        shownBy={props.shownBy}
        onClosed={() => {
          setState('closed');
        }}
        onForgotten={() => {
          client.setQueryData(queryKey, true);
          props.onForgotten?.(run);
        }}
      />
    );
  }

  return (
    <button
      type="button"
      className={pageStyles.button}
      disabled={isCatchingUp}
      onClick={() => {
        setState('asking');
      }}
    >
      Forget run
    </button>
  );
}
