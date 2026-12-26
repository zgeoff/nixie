import { useState, useSyncExternalStore } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ANSWERED_OFFERS_KEY } from './constants.ts';
import { parseAnsweredOffers } from './parse-answered-offers.ts';

export interface NoteOffer {
  readonly isOpen: boolean;

  // whether this browser could not store your answer
  readonly isUnstored: boolean;
  readonly close: () => void;
}

// The offer to add a note to one moment. This browser remembers that you answered it.
export function useNoteOffer(momentID: string): NoteOffer {
  const storage = useNixieClient().storage;
  const text = useSyncExternalStore(storage.subscribe, () => storage.read(ANSWERED_OFFERS_KEY));

  // another part of this tab hears of no write of its own, so the answer stays here too
  const [answer, setAnswer] = useState<'none' | 'stored' | 'unstored'>('none');

  return {
    isOpen: answer === 'none' && !parseAnsweredOffers(text).includes(momentID),
    isUnstored: answer === 'unstored',
    close: () => {
      const answered = parseAnsweredOffers(storage.read(ANSWERED_OFFERS_KEY));
      const isStored = storage.write(ANSWERED_OFFERS_KEY, JSON.stringify([...answered, momentID]));
      const given = isStored ? 'stored' : 'unstored';

      setAnswer(given);
    },
  };
}
