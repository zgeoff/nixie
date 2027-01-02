import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { describeChangeError } from './describe-change-error.ts';
import type { ListedRule } from './types.ts';

export interface RuleStateControlsProps {
  readonly rule: ListedRule;
  readonly onForgotten: () => void;
}

// Retires a rule in force, restores a retired one, and forgets either.
export function RuleStateControls(props: RuleStateControlsProps): ReactNode {
  const rule = props.rule;
  const queryClient = useQueryClient();
  const press = usePress('rules.change', rule.version);
  const isCatchingUp = useCatchingUp('rules.list');
  const [isForgetting, setForgetting] = useState(false);
  const isRetired = rule.state === 'retired';
  const [review, setReview] = useState<number | null>(null);

  const close = () => {
    setReview(null);
  };

  const label = isRetired ? 'Restore' : 'Retire';
  const next = isRetired ? 'restore' : 'retire';

  const readAgain = (): Promise<unknown> =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
      queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.history') }),
    ]);

  const change = useMutation({
    mutationFn: (kind: 'retire' | 'restore') =>
      runForValue(press, { kind, rule: rule.rule, base: rule.version }),
    onSettled: async () => {
      close();

      await readAgain();
    },
  });

  const lead = isRetired ? 'The rule was not restored.' : 'The rule was not retired.';

  return (
    <>
      <div className={pageStyles.actions}>
        <Pressable
          label={label}
          kind="plain"
          size="medium"
          disabled={change.isPending || isCatchingUp}
          onClick={() => {
            change.reset();

            setReview(rule.version);
          }}
        />
        <ActionMenu
          label="Rule actions"
          items={[
            {
              label: 'Forget',
              disabled: change.isPending || isCatchingUp,
              onSelect: () => {
                setForgetting(true);
              },
            },
          ]}
        />
      </div>
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this rule"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={() => {
            props.onForgotten();
            void readAgain();
          }}
          question="Forget this rule for good? It stops at once, and nixie erases every version of it."
          shownBy="rules.list"
          subject={{ type: 'rules.rule', id: rule.item }}
        />
      ) : null}
      {review === null ? null : (
        <ConfirmationDialog
          heading={`${label} this rule?`}
          onDismiss={change.isPending ? null : close}
        >
          <p>{rule.body?.name ?? rule.rule}</p>
          {review === rule.version ? (
            <p>
              {isRetired
                ? 'This restores the saved version with its existing limits and end date.'
                : 'This stops the rule from applying. You can restore it later.'}
            </p>
          ) : (
            <p role="alert">The rule changed. Read the latest version first.</p>
          )}
          <ConfirmButtons
            confirmLabel={`${label} rule`}
            cancelLabel="Keep"
            disabled={review !== rule.version || change.isPending || isCatchingUp}
            pending={change.isPending}
            onCancel={close}
            onConfirm={() => {
              change.mutate(next);
            }}
          />
          <PressWait press={press} />
        </ConfirmationDialog>
      )}
      {change.isError ? <p role="alert">{describeChangeError(lead, change.error)}</p> : null}
    </>
  );
}
