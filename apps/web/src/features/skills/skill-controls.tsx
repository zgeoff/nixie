import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import type { WrittenSkill } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';

export interface SkillControlsProps {
  // the newest version of the skill
  readonly skill: WrittenSkill;
  readonly onForgotten: () => void;
}

// Retire the skill in force, bring back a retired one, or forget it.
export function SkillControls(props: SkillControlsProps): ReactNode {
  const skill = props.skill;
  const [confirm, setConfirm] = useState<'retire' | 'forget' | null>(null);
  const retire = usePress('skills.retire', skill);
  const restore = usePress('skills.restore', skill);
  const isCatchingUp = useCatchingUp('skills.open');
  const readAgain = useSkillReads();

  const change = useMutation({
    mutationFn: async (picked: 'retire' | 'restore') => {
      await match(picked)
        .with('retire', () => runOperation(retire, { name: skill.name }))
        .with('restore', () => runOperation(restore, { name: skill.name }))
        .exhaustive();
    },
    onSuccess: () => {
      setConfirm(null);
    },
    onSettled: readAgain,
  });

  const isOff = change.isPending || isCatchingUp;

  const close = () => {
    change.reset();

    setConfirm(null);
  };

  const actions = [
    {
      label: 'Forget',
      disabled: isOff,
      onSelect: () => {
        setConfirm('forget');
      },
    },
  ];

  if (skill.state === 'in-force') {
    actions.unshift({
      label: 'Retire',
      disabled: isOff,
      onSelect: () => {
        setConfirm('retire');
      },
    });
  }

  const failure = change.isError ? (
    <p role="alert">{describePressError('The change did not finish.', change.error)}</p>
  ) : null;

  return (
    <>
      {skill.state === 'retired' ? (
        <Pressable
          label="Bring back"
          size="small"
          kind="sky"
          disabled={isOff}
          onClick={() => {
            change.mutate('restore');
          }}
          type="button"
        />
      ) : null}
      <ActionMenu label="Skill actions" items={actions} />
      {confirm === 'retire' && skill.state === 'in-force' ? (
        <ConfirmationDialog
          heading={`Retire ${skill.name}?`}
          onDismiss={change.isPending ? null : close}
        >
          <p>You can bring it back with its files and history.</p>
          <ConfirmButtons
            disabled={isOff}
            pending={change.isPending}
            cancelLabel="Keep active"
            confirmLabel="Retire skill"
            onCancel={close}
            onConfirm={() => {
              change.mutate('retire');
            }}
          />
          <PressWait press={retire} />
          {failure}
        </ConfirmationDialog>
      ) : (
        failure
      )}
      <PressWait press={restore} />
      {confirm === 'forget' ? (
        <ForgetConfirmation
          label="Forget this skill"
          onClosed={close}
          onForgotten={() => {
            props.onForgotten();
            void readAgain();
          }}
          question={`Forget the skill ${skill.name} for good? nixie erases every version of it.`}
          shownBy="skills.open"
          subject={{ type: 'skills.skill', id: skill.skillID }}
        />
      ) : null}
    </>
  );
}
