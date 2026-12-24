import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { readRefusalCode } from '../act/read-refusal-code.ts';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { describePressError } from '../errors/describe-press-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

export interface TaskRulesUndoProps {
  // the action of the approved card that gave the task its rules
  readonly grantActionID: string;
}

// Takes back the rules that one approved card gave a task, and names each one that stays.
export function TaskRulesUndo(props: TaskRulesUndoProps): ReactNode {
  const queryClient = useQueryClient();
  const press = usePress('rules.take-back-task', props.grantActionID);

  const undo = useMutation({
    mutationFn: () => runForValue(press, { grantActionID: props.grantActionID }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
  });

  if (undo.isSuccess) {
    return <TakenBackText taken={undo.data} />;
  }

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={undo.isPending}
        onClick={() => {
          undo.mutate();
        }}
        type="button"
      >
        Undo
      </button>
      <PressWait press={press} />
      {undo.isError ? (
        <p role="alert">
          {readRefusalCode(undo.error) === 'missing'
            ? 'Nothing is left to take back.'
            : describePressError('The rules were not taken back.', undo.error)}
        </p>
      ) : null}
    </>
  );
}

interface TakenBackTextProps {
  readonly taken: OutputOf<'rules.take-back-task'>;
}

function TakenBackText(props: TakenBackTextProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state: 'any' }));

  const left = props.taken.left.map(
    (id) => listed.data?.find((rule) => rule.rule === id)?.body?.name ?? id,
  );

  return (
    <div role="status">
      <p>
        {props.taken.takenBack.length === 0
          ? 'Nothing was taken back.'
          : 'The rules from this approval are taken back.'}
      </p>
      {left.length === 0 ? null : (
        <>
          <p>You changed these since, so they stay:</p>
          <ul aria-label="Rules that stay">
            {left.map((name, index) => (
              <li key={index}>{name}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
