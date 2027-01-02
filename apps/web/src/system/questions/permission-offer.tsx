import { Disclosure, Pressable, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { cardDisclosure } from './card-disclosure.ts';
import { RuleSentence } from './rule-sentence.tsx';

export interface PermissionOfferProps {
  // the rule in words
  readonly words: string;
  readonly isDisabled: boolean;
  readonly onAllow: () => void;
}

// The rule that would let nixie do this without asking, folded, so approving once stays the near press.
export function PermissionOffer(props: PermissionOfferProps): ReactNode {
  return (
    <Disclosure
      label="Remember a permission"
      aria-label="Remember a permission"
      className={cardDisclosure}
    >
      <Stack gap="tight">
        <p>Saving a permission also approves this request.</p>
        <p>
          <RuleSentence sentence={props.words} />
        </p>
        <div>
          <Pressable
            disabled={props.isDisabled}
            kind="plain"
            label="Always allow"
            name="always-allow"
            onClick={props.onAllow}
            size="small"
          />
        </div>
      </Stack>
    </Disclosure>
  );
}
