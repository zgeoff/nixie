import { useEffect, useEffectEvent } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

const searchDelayMs = 200;

// Use the current filters even when one changes while the user is typing.
export function useMomentSearch(
  text: string,
  submitted: string,
  onSearch: (query: string) => void,
): void {
  const nixie = useNixieClient();
  const search = useEffectEvent(onSearch);
  const words = text.trim();

  useEffect(
    () =>
      words === submitted || words === ''
        ? undefined
        : nixie.startTimer(() => {
            search(words);
          }, searchDelayMs),
    [nixie, words, submitted],
  );
}
