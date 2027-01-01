import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../design/disclosure/disclosure.tsx';
import { pageStyles } from '../shell/page-styles.ts';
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
    <Disclosure
      label="Remember a permission"
      aria-label="Remember a permission"
      className={cardDisclosure}
    >
      <p>Saving a permission also approves this request.</p>
      <div className={permission}>
        <p>
          <RuleSentence sentence={props.words} />
        </p>
        <button
          className={pageStyles.button}
          disabled={props.isDisabled}
          name="always-allow"
          onClick={props.onAllow}
          type="button"
        >
          Always allow
        </button>
      </div>
    </Disclosure>
  );
}
