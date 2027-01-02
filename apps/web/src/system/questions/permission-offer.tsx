import { Disclosure, Pressable, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { cardDisclosure } from './card-disclosure.ts';
import type { RuleOffer } from './find-rule-offer.ts';
import { RuleSentence } from './rule-sentence.tsx';
import { useRuleNames } from './use-rule-names.ts';

export interface PermissionOfferProps {
  readonly offer: RuleOffer;
  readonly isDisabled: boolean;
  readonly onAllow: () => void;
}

// The rule that would let nixie do this without asking, folded, so approving once stays the near press.
export function PermissionOffer(props: PermissionOfferProps): ReactNode {
  const offer = props.offer;
  const names = useRuleNames(offer.words, offer.rule);

  return (
    <Disclosure
      label="Remember a permission"
      aria-label="Remember a permission"
      className={cardDisclosure}
    >
      <Stack gap="tight">
        <p>Saving a permission also approves this request.</p>
        <p>
          <RuleSentence names={names} sentence={offer.words} />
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
