import type { ValueForm } from '../scrub/build-value-forms.ts';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import type { CardPart, SecretScrub } from '../types.ts';
import { findLeavingRefusal } from './find-leaving-refusal.ts';
import type { PageChecks } from './types.ts';

export interface TypedOnPage {
  readonly tab: string;
  readonly value: string;
  readonly cardPart: CardPart | undefined;

  // the only sites a request may carry the value to
  readonly origins: readonly string[];
}

export interface HeldOnPage {
  readonly forms: readonly ValueForm[];
  readonly origins: readonly string[];
}

export interface PageHold {
  // the page's card fields are empty, so acts on the tab are safe again
  readonly endCard: () => void;

  // the tab left the page, so nothing of the values is on it
  readonly release: () => void;
}

export interface TypedValues {
  // Knows the values until they are released.
  readonly hold: (typed: readonly TypedOnPage[]) => PageHold;
  readonly checks: PageChecks;
}

interface HeldValue extends HeldOnPage {
  readonly tab: string;
  readonly release: () => void;
}

// The values that sit in nixie's own browser now, from before they are typed until the tab leaves
// the page. While one does, every result is cut of it and every request the browser makes is
// checked for it.
export function createTypedValues(scrub: SecretScrub): TypedValues {
  const held = new Set<HeldValue>();
  const cards = new Map<symbol, string>();

  return {
    hold: (typed) => {
      const added = typed.map((entry) => ({
        tab: entry.tab,
        origins: entry.origins,
        forms: buildValueForms(entry.value, entry.cardPart),
        release: scrub.hold(entry.value, entry.cardPart),
      }));

      for (const entry of added) {
        held.add(entry);
      }

      const id = Symbol('card');
      const card = typed.find((entry) => entry.cardPart !== undefined);

      if (card !== undefined) {
        cards.set(id, card.tab);
      }

      const endCard = (): void => {
        cards.delete(id);
      };

      return {
        endCard,
        release: () => {
          endCard();

          for (const entry of added) {
            entry.release();
            held.delete(entry);
          }
        },
      };
    },
    checks: {
      findRequestRefusal: (request) => findLeavingRefusal({ held: [...held], scrub }, request),
      findPictureRefusal: (tab) =>
        [...held].some((entry) => tab === null || entry.tab === tab)
          ? 'the page holds a secret that nixie typed, so it takes no picture until the page is left'
          : null,
      findActRefusal: (tab) =>
        [...cards.values()].some((holding) => tab === null || holding === tab)
          ? 'the tab holds a card that nixie typed, so clicks, scrolls and downloads wait until the card is gone'
          : null,
    },
  };
}
