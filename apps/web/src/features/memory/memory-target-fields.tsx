import type { ReactNode } from 'react';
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
    <span className={pageStyles.form}>
      <input
        aria-label="New topic"
        onChange={(event) => {
          const options = { before: target.topic, limit: MAX_TOPIC_LENGTH };

          props.onChange({ ...target, topic: cutText(event.target.value, options) });
        }}
        placeholder="Such as Garden/Beans"
        value={target.topic}
      />
      <MemorySubjectSelect
        onChange={(subject) => {
          props.onChange({ ...target, subject });
        }}
        subject={target.subject}
      />
    </span>
  );
}
