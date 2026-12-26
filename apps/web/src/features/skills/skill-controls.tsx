import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { WrittenSkill } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';

export interface SkillControlsProps {
  // the newest version of the skill
  readonly skill: WrittenSkill;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

// Retire the skill in force, bring back a retired one, or forget it.
export function SkillControls(props: SkillControlsProps): ReactNode {
  const skill = props.skill;
  const nixie = useNixieClient();
  const [isForgetting, setForgetting] = useState(false);
  const retire = usePress('skills.retire', skill);
  const restore = usePress('skills.restore', skill);
  const isCatchingUp = useCatchingUp('skills.open');
  const readAgain = useSkillReads();
  const listed = useQuery(buildOperationQuery(nixie, 'skills.list', {}));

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

  // Bringing back a name brings back yours first, so the assistant's waits until yours is back.
  const yoursFirst =
    skill.state === 'retired' && skill.layer === 'assistant'
      ? listed.data?.skills.find(
          (other) =>
            other.name === skill.name && other.layer === 'yours' && other.state === 'retired',
        )
      : undefined;

  const comesBack =
    skill.state === 'in-force' && skill.yours !== null
      ? ` Your own skill ${skill.name} then comes back into force.`
      : '';

  return (
    <>
      <div className={pageStyles.actions}>
        {skill.state === 'retired' && yoursFirst === undefined ? (
          <button
            className={pageStyles.button}
            disabled={isOff || !listed.isSuccess}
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
      {yoursFirst === undefined ? null : (
        <p>
          You have a retired skill of this name too.{' '}
          <Link
            className={pageStyles.link}
            params={{ skillID: yoursFirst.skillID }}
            to="/skills/$skillID"
          >
            Bring yours back
          </Link>{' '}
          before you bring back this one.
        </p>
      )}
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
