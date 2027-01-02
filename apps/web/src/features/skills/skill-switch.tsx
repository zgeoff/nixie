import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Switch } from '../../system/design/switch/switch.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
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

  const enabled = change.isPending ? change.variables : skill.isOn;

  return (
    <>
      <Switch
        label={`Use ${skill.name}`}
        isOn={enabled}
        disabled={change.isPending || isCatchingUp}
        onChange={(isOn) => {
          change.mutate(isOn);
        }}
      />
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError('The switch did not change.', change.error)}</p>
      ) : null}
    </>
  );
}
