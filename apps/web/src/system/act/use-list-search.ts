import { useEffect, useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';

// While the person types, leave the last query alone. Enter and clearing take effect immediately.
export function useListSearch(delayMs = 200) {
  const nixie = useNixieClient();
  const [words, setWords] = useState('');
  const [query, setQuery] = useState('');
  const trimmed = words.trim();

  useEffect(
    () =>
      trimmed === query
        ? undefined
        : nixie.startTimer(() => {
            setQuery(trimmed);
          }, delayMs),
    [delayMs, nixie, query, trimmed],
  );

  return {
    query,
    isTyping: trimmed !== query,
    field: {
      words,
      onSearch: (text: string) => {
        setWords(text);

        if (text.trim() === '') {
          setQuery('');
        }
      },
      onSubmit: () => {
        setQuery(trimmed);
      },
    },
  };
}
