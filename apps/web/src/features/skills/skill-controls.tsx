import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { P, match } from 'ts-pattern';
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
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

type Pick = { readonly kind: 'retire' } | { readonly kind: 'undo'; readonly changeID: string };

// Retire the skill in force, take back its last change, bring back a retired one, or forget it.
export function SkillControls(props: SkillControlsProps): ReactNode {
  const skill = props.skill;
  const [isForgetting, setForgetting] = useState(false);
  const retire = usePress('skills.retire', skill);
  const undo = usePress('skills.undo', skill);
  const isCatchingUp = useCatchingUp('skills.open');
  const readAgain = useSkillReads();

  const change = useMutation({
    mutationFn: async (picked: Pick) => {
      await match(picked)
        .with({ kind: 'retire' }, () => runOperation(retire, { name: skill.name }))
        .with({ kind: 'undo' }, (last) => runOperation(undo, { changeID: last.changeID }))
        .exhaustive();
    },
    onSettled: readAgain,
  });

  const [last] = skill.history;
  const isOff = change.isPending || isCatchingUp;

  // An undo of a skill's first version would retire it, which has a button of its own.
  const undoLabel = match([skill.state, last?.kind])
    .with(['retired', 'retire'], () => 'Bring back')
    .with(['in-force', 'edit'], () => 'Undo the last change')
    .with([P._, P._], () => null)
    .exhaustive();

  const comesBack =
    skill.state === 'in-force' && skill.yours !== null
      ? ` Your own skill ${skill.name} then comes back into force.`
      : '';

  return (
    <>
      <div className={pageStyles.actions}>
        {undoLabel === null || last === undefined ? null : (
          <button
            className={pageStyles.button}
            disabled={isOff}
            onClick={() => {
              change.mutate({ kind: 'undo', changeID: last.changeID });
            }}
            type="button"
          >
            {undoLabel}
          </button>
        )}
        {skill.state === 'in-force' ? (
          <button
            className={pageStyles.button}
            disabled={isOff}
            onClick={() => {
              change.mutate({ kind: 'retire' });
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
      <PressWait press={undo} />
      {change.isError ? (
        <p role="alert">{describePressError('The change did not finish.', change.error)}</p>
      ) : null}
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this skill"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={(mayLeaveQuotes) => {
            props.onForgotten(mayLeaveQuotes);
            void readAgain();
          }}
          question={`Forget the skill ${skill.name} for good? nixie erases every version of it.${comesBack}`}
          shownBy="skills.open"
          subject={{ type: 'skills.skill', id: skill.skillID }}
        />
      ) : null}
    </>
  );
}
