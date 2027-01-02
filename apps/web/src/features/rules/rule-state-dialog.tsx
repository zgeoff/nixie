import { ConfirmDialog, ErrorNote } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { describeChangeError } from './describe-change-error.ts';
import type { ListedRule } from './types.ts';

interface RuleStateDialogProps {
  readonly rule: ListedRule;
  readonly readAgain: () => Promise<unknown>;
  readonly onClose: () => void;
}

// Retires or restores the rule as it was when the dialog opened, and nothing once it changed since.
export function RuleStateDialog(props: RuleStateDialogProps): ReactNode {
  const [rule] = useState(props.rule);
  const isRetired = rule.state === 'retired';
  const label = isRetired ? 'Restore' : 'Retire';
  const lead = isRetired ? 'The rule was not restored.' : 'The rule was not retired.';
  const hasChanged = props.rule.version !== rule.version;
  const press = usePress('rules.change', rule.version);
  const isCatchingUp = useCatchingUp('rules.list');

  const change = useMutation({
    mutationFn: () =>
      runForValue(press, {
        kind: isRetired ? 'restore' : 'retire',
        rule: rule.rule,
        base: rule.version,
      }),
    onSettled: async (_saved, error) => {
      await props.readAgain();

      if (error === null) {
        props.onClose();
      }
    },
  });

  return (
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel={`${label} rule`}
      heading={`${label} this rule?`}
      isDisabled={change.isPending || isCatchingUp || hasChanged}
      isPending={change.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        change.mutate();
      }}
      status={
        <>
          <PressWait press={press} />
          {change.isError ? <ErrorNote>{describeChangeError(lead, change.error)}</ErrorNote> : null}
          {hasChanged && change.isIdle ? (
            <p role="alert">The rule changed. Read the latest version first.</p>
          ) : null}
        </>
      }
    >
      <p>{rule.body?.name ?? rule.rule}</p>
      <p>
        {isRetired
          ? 'This restores the saved version with its existing limits and end date.'
          : 'This stops the rule from applying. You can restore it later.'}
      </p>
    </ConfirmDialog>
  );
}
