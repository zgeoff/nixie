import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { TaskPressButton } from './task-press-button.tsx';
import type { OfferedRules } from './types.ts';

export interface RuleOfferProps {
  readonly taskID: string;
  readonly rules: OfferedRules;
  readonly shownBy: 'tasks.read' | 'tasks.notices';

  // Whether your yes makes a change that waits for it, which can need no rule.
  readonly isChangeWaiting?: boolean;
}

// What lets the task work without asking you each time, after a change. You allow it all at once, or
// leave it to ask.
export function RuleOffer(props: RuleOfferProps): ReactNode {
  const rules = props.rules;
  const isChangeWaiting = props.isChangeWaiting === true;
  const [isAllowed, setAllowed] = useState(false);

  if (isAllowed) {
    return (
      <p role="status">
        {isChangeWaiting ? 'The task changed.' : 'The task may do these without asking you.'}
      </p>
    );
  }

  return (
    <section aria-label="Allow what the task does" className={pageStyles.stack}>
      {isChangeWaiting ? (
        <p>The change waits for your yes. The task goes on as it was until then.</p>
      ) : null}
      {rules.changes.length === 0 ? null : (
        <>
          <p>To let the task work without asking you each time, allow:</p>
          <SentenceList sentences={rules.changes} />
        </>
      )}
      {rules.changes.length === 0 && !isChangeWaiting ? null : (
        <TaskPressButton
          failure="Nothing was allowed."
          input={{ taskID: props.taskID }}
          label={isChangeWaiting ? 'Agree to the change' : 'Allow these'}
          onDone={() => {
            setAllowed(true);
          }}
          operation="rules.grant-task"
          shown={rules}
          shownBy={props.shownBy}
        />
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
      {rules.refusedPlaces.length === 0 ? null : (
        <>
          <p>A rule refuses these places:</p>
          <SentenceList sentences={rules.refusedPlaces} />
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
