import { ActionMenu, Pressable } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { RuleStateDialog } from './rule-state-dialog.tsx';
import type { ListedRule } from './types.ts';

export interface RuleStateControlsProps {
  readonly rule: ListedRule;
  readonly onForgotten: () => void;
}

// Retires a rule in force, restores a retired one, and forgets either.
export function RuleStateControls(props: RuleStateControlsProps): ReactNode {
  const rule = props.rule;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('rules.list');
  const [opened, setOpened] = useState<'forget' | 'state' | null>(null);

  const close = () => {
    setOpened(null);
  };

  const readAgain = (): Promise<unknown> =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
      queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.history') }),
    ]);

  return (
    <>
      <Pressable
        aria-haspopup="dialog"
        disabled={isCatchingUp}
        kind="plain"
        label={rule.state === 'retired' ? 'Restore' : 'Retire'}
        onClick={() => {
          setOpened('state');
        }}
        size="medium"
      />
      <ActionMenu
        label="Rule actions"
        items={[
          {
            label: 'Forget',
            disabled: isCatchingUp,
            onSelect: () => {
              setOpened('forget');
            },
          },
        ]}
      />
      {opened === 'forget' ? (
        <ForgetConfirmation
          label="Forget this rule"
          onClosed={close}
          onForgotten={() => {
            props.onForgotten();
            void readAgain();
          }}
          question="Forget this rule for good? It stops at once, and nixie erases every version of it."
          shownBy="rules.list"
          subject={{ type: 'rules.rule', id: rule.item }}
        />
      ) : null}
      {opened === 'state' ? (
        <RuleStateDialog onClose={close} readAgain={readAgain} rule={rule} />
      ) : null}
    </>
  );
}
