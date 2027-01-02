import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';

export type Level = 'known' | 'blocked';

const levels = [
  { value: 'known', label: 'Known' },
  { value: 'blocked', label: 'Blocked' },
] as const;

interface PlaceLevelProps {
  readonly value: Level;
  readonly disabled: boolean;
  readonly onChange: (level: Level) => void;
}

export function PlaceLevel(props: PlaceLevelProps): ReactNode {
  return (
    <fieldset className={pageStyles.actions} disabled={props.disabled}>
      <legend>Status</legend>
      {levels.map((choice) => (
        <label key={choice.value} className={pageStyles.check}>
          <input
            type="radio"
            name="place-level"
            checked={props.value === choice.value}
            onChange={() => {
              props.onChange(choice.value);
            }}
          />
          {choice.label}
        </label>
      ))}
      <p className={pageStyles.muted}>
        {props.value === 'known'
          ? 'Your rules can allow nixie to contact known places without asking.'
          : 'With the starter rules, nixie can’t contact blocked places.'}
      </p>
    </fieldset>
  );
}
