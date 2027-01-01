import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
  const [isForgetting, setForgetting] = useState(false);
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
    onSettled: readAgain,
  });

  const isOff = change.isPending || isCatchingUp;

  return (
    <>
      <div className={pageStyles.rowHeader}>
        <p className={pageStyles.muted}>
          {skill.state === 'retired'
            ? 'Bring it back to use it again.'
            : 'Retire to keep the files and history. Forget to erase every version.'}
        </p>
        <div className={pageStyles.actions}>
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
          {skill.state === 'in-force' ? (
            <Pressable
              label="Retire"
              size="small"
              kind="plain"
              disabled={isOff}
              onClick={() => {
                change.mutate('retire');
              }}
              type="button"
            />
          ) : null}
          {isForgetting ? null : (
            <Pressable
              label="Forget"
              size="small"
              kind="plain"
              onClick={() => {
                setForgetting(true);
              }}
              type="button"
            />
          )}
        </div>
      </div>
      <PressWait press={retire} />
      <PressWait press={restore} />
      {change.isError ? (
        <p role="alert">{describePressError('The change did not finish.', change.error)}</p>
      ) : null}
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this skill"
          onClosed={() => {
            setForgetting(false);
          }}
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
