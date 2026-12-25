import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useSkillReads } from './use-skill-reads.ts';

export interface SkillSwitchProps {
  readonly skill: { readonly name: string; readonly isOn: boolean };
}

// Turns the name on or off, for whichever skill of that name is in force.
export function SkillSwitch(props: SkillSwitchProps): ReactNode {
  const skill = props.skill;
  const press = usePress('skills.switch', skill);
  const isCatchingUp = useCatchingUp('skills.list');
  const readAgain = useSkillReads();

  const change = useMutation({
    mutationFn: (isOn: boolean) => runForValue(press, { name: skill.name, isOn }),
    onSettled: readAgain,
  });

  return (
    <>
      <label className={pageStyles.check}>
        <input
          aria-label={`Use ${skill.name}`}
          checked={change.isPending ? change.variables : skill.isOn}
          disabled={change.isPending || isCatchingUp}
          onChange={(event) => {
            change.mutate(event.target.checked);
          }}
          role="switch"
          type="checkbox"
        />
        {skill.isOn ? 'On' : 'Off'}
      </label>
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError('The switch did not change.', change.error)}</p>
      ) : null}
    </>
  );
}
