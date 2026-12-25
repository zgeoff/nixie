import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { describeChangeError } from './describe-change-error.ts';
import type { ListedRule } from './types.ts';

export interface RuleStateControlsProps {
  readonly rule: ListedRule;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

// Retires a rule in force, restores a retired one, and forgets either.
export function RuleStateControls(props: RuleStateControlsProps): ReactNode {
  const rule = props.rule;
  const queryClient = useQueryClient();
  const press = usePress('rules.change', rule.version);
  const isCatchingUp = useCatchingUp('rules.list');
  const [isForgetting, setForgetting] = useState(false);
  const isRetired = rule.state === 'retired';
  const next = isRetired ? 'restore' : 'retire';

  const readAgain = (): Promise<unknown> =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
      queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.history') }),
    ]);

  const change = useMutation({
    mutationFn: (kind: 'retire' | 'restore') =>
      runForValue(press, { kind, rule: rule.rule, base: rule.version }),
    onSettled: readAgain,
  });

  const lead = isRetired ? 'The rule was not restored.' : 'The rule was not retired.';

  if (isForgetting) {
    return (
      <ForgetConfirmation
        label="Forget this rule"
        onClosed={() => {
          setForgetting(false);
        }}
        onForgotten={(mayLeaveQuotes) => {
          props.onForgotten(mayLeaveQuotes);
          void readAgain();
        }}
        question="Forget this rule for good? It stops at once, and nixie erases every version of it."
        shownBy="rules.list"
        subject={{ type: 'rules.rule', id: rule.item }}
      />
    );
  }

  return (
    <>
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={change.isPending || isCatchingUp}
          onClick={() => {
            change.mutate(next);
          }}
          type="button"
        >
          {isRetired ? 'Restore' : 'Retire'}
        </button>
        <button
          className={pageStyles.button}
          disabled={change.isPending || isCatchingUp}
          onClick={() => {
            setForgetting(true);
          }}
          type="button"
        >
          Forget
        </button>
      </div>
      <PressWait press={press} />
      {change.isError ? <p role="alert">{describeChangeError(lead, change.error)}</p> : null}
    </>
  );
}
