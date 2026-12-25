import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { OfferedRules } from './types.ts';

export interface RuleOfferProps {
  readonly rules: OfferedRules;
}

// What a changed task may still ask you for, and what a rule refuses it. nixie asks for the rest on a
// card of its own.
export function RuleOffer(props: RuleOfferProps): ReactNode {
  const rules = props.rules;

  return (
    <section aria-label="Allow what the task does" className={pageStyles.stack}>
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
