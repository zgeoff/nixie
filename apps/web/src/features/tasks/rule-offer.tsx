import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { TaskPressButton } from './task-press-button.tsx';
import type { OfferedRules } from './types.ts';

export interface RuleOfferProps {
  readonly taskID: string;
  readonly rules: OfferedRules;
  readonly shownBy: 'tasks.read' | 'tasks.notices';
}

// The rules that let the task work without asking you each time, after a change took back the ones it
// had. You allow them all at once, or leave it to ask.
export function RuleOffer(props: RuleOfferProps): ReactNode {
  const rules = props.rules;
  const [isAllowed, setAllowed] = useState(false);

  if (isAllowed) {
    return <p role="status">The task may do these without asking you.</p>;
  }

  return (
    <section aria-label="Allow what the task does" className={pageStyles.stack}>
      {rules.changes.length === 0 ? null : (
        <>
          <p>To let the task work without asking you each time, allow:</p>
          <SentenceList sentences={rules.changes} />
          <TaskPressButton
            failure="Nothing was allowed."
            input={{ taskID: props.taskID }}
            label="Allow these"
            onDone={() => {
              setAllowed(true);
            }}
            operation="rules.grant-task"
            shown={rules}
            shownBy={props.shownBy}
          />
        </>
      )}
      {rules.mayStillAsk.length === 0 ? null : (
        <>
          <p>It may still ask you for:</p>
          <SentenceList sentences={rules.mayStillAsk} />
        </>
      )}
      {rules.refused.length === 0 ? null : (
        <>
          <p>A rule refuses it:</p>
          <SentenceList sentences={rules.refused} />
        </>
      )}
    </section>
  );
}

interface SentenceListProps {
  readonly sentences: readonly string[];
}

function SentenceList(props: SentenceListProps): ReactNode {
  return (
    <ul className={pageStyles.list}>
      {props.sentences.map((sentence) => (
        <li key={sentence}>{sentence}</li>
      ))}
    </ul>
  );
}
