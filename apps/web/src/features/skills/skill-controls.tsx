import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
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
      <div className={pageStyles.actions}>
        {skill.state === 'retired' ? (
          <button
            className={pageStyles.button}
            disabled={isOff}
            onClick={() => {
              change.mutate('restore');
            }}
            type="button"
          >
            Bring back
          </button>
        ) : null}
        {skill.state === 'in-force' ? (
          <button
            className={pageStyles.button}
            disabled={isOff}
            onClick={() => {
              change.mutate('retire');
            }}
            type="button"
          >
            Retire
          </button>
        ) : null}
        {isForgetting ? null : (
          <button
            className={pageStyles.button}
            onClick={() => {
              setForgetting(true);
            }}
            type="button"
          >
            Forget
          </button>
        )}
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
