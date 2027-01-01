import type { ReactNode } from 'react';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MAX_TOPIC_LENGTH } from './constants.ts';
import { cutText } from './cut-text.ts';
import { MemorySubjectSelect } from './memory-subject-select.tsx';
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

export function MemoryTargetFields(props: MemoryTargetFieldsProps): ReactNode {
  const target = props.target;

  return (
    <div className={pageStyles.form}>
      <TextField
        label="New topic"
        onChange={(event) => {
          props.onChange({ ...target, topic: cutText(event.target, MAX_TOPIC_LENGTH) });
        }}
        placeholder="Such as Garden/Beans"
        value={target.topic}
      />
      <label className={pageStyles.field}>
        About
        <MemorySubjectSelect
          onChange={(subject) => {
            props.onChange({ ...target, subject });
          }}
          subject={target.subject}
        />
      </label>
    </div>
  );
}
