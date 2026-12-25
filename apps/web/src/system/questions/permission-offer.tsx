import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { cardDisclosure } from './card-disclosure.ts';
import { RuleSentence } from './rule-sentence.tsx';

export interface PermissionOfferProps {
  // the rule in words
  readonly words: string;
  readonly isDisabled: boolean;
  readonly onAllow: () => void;
}

const permission = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  marginTop: '3',
});

// The rule that would let nixie do this without asking, folded, so approving once stays the near press.
export function PermissionOffer(props: PermissionOfferProps): ReactNode {
  return (
    <details aria-label="Remember a permission" className={cardDisclosure}>
      <summary>Remember a permission</summary>
      <p>Saving a permission also approves this request.</p>
      <div className={permission}>
        <p>
          <RuleSentence sentence={props.words} />
        </p>
        <button
          disabled={props.isDisabled}
          name="always-allow"
          onClick={props.onAllow}
          type="button"
        >
          Always allow
        </button>
      </div>
    </details>
  );
}
