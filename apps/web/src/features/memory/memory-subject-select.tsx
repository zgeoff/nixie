import { isOneOf } from '@zgeoff/std';
import type { ReactNode } from 'react';
import type { MemorySubject } from './types.ts';

const subjects = ['owner', 'shared', 'self'] as const;

const labels = {
  owner: 'About you',
  shared: 'About you both',
  self: "nixie's self-notes",
} as const satisfies Record<MemorySubject, string>;

export interface MemorySubjectSelectProps {
  readonly subject: MemorySubject;
  readonly onChange: (subject: MemorySubject) => void;
}

export function MemorySubjectSelect(props: MemorySubjectSelectProps): ReactNode {
  return (
    <select
      aria-label="Whose it is"
      onChange={(event) => {
        const value = event.target.value;

        if (isOneOf(value, subjects)) {
          props.onChange(value);
        }
      }}
      value={props.subject}
    >
      {subjects.map((subject) => (
        <option key={subject} value={subject}>
          {labels[subject]}
        </option>
      ))}
    </select>
  );
}
