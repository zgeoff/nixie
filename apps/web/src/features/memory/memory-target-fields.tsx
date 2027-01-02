import { FieldGrid, Select, TextField } from '@heynixie/design-system';
import { isOneOf } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { MAX_TOPIC_LENGTH } from './constants.ts';
import { cutText } from './cut-text.ts';
import type { MemorySubject } from './types.ts';

export interface MemoryTarget {
  readonly topic: string;

  // null until the user says, when the ticked items are not all of one kind
  readonly subject: MemorySubject | null;
}

export interface MemoryTargetFieldsProps {
  readonly target: MemoryTarget;
  readonly onChange: (target: MemoryTarget) => void;
}

const subjects = ['owner', 'shared', 'self'] as const;

const labels = {
  owner: 'About you',
  shared: 'About you both',
  self: "nixie's self-notes",
} as const satisfies Record<MemorySubject, string>;

export function MemoryTargetFields(props: MemoryTargetFieldsProps): ReactNode {
  const target = props.target;

  return (
    <FieldGrid>
      <TextField
        label="New topic"
        onChange={(event) => {
          props.onChange({ ...target, topic: cutText(event.target, MAX_TOPIC_LENGTH) });
        }}
        placeholder="Such as Garden/Beans"
        value={target.topic}
      />
      <Select
        label="Whose it is"
        missingOption={
          target.subject === null ? { value: '', label: 'Choose whose they are' } : undefined
        }
        onChange={(event) => {
          const subject = event.target.value;

          if (isOneOf(subject, subjects)) {
            props.onChange({ ...target, subject });
          }
        }}
        value={target.subject ?? ''}
      >
        {subjects.map((subject) => (
          <option key={subject} value={subject}>
            {labels[subject]}
          </option>
        ))}
      </Select>
    </FieldGrid>
  );
}
