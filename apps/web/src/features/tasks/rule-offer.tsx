import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ApprovalsLink } from './approvals-link.tsx';
import type { OfferedRules } from './types.ts';

export interface RuleOfferProps {
  readonly rules: OfferedRules;

  // Whether your yes makes a change that waits for it, which can need no rule.
  readonly isChangeWaiting?: boolean;
}

// What lets the task work without asking you each time, after a change. A card asks you for it all at
// once.
export function RuleOffer(props: RuleOfferProps): ReactNode {
  const rules = props.rules;
  const isChangeWaiting = props.isChangeWaiting === true;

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
        <p>
          <ApprovalsLink>Answer in Approvals</ApprovalsLink>
        </p>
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
