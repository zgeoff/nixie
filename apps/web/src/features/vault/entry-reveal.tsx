import { CodeBlock, ErrorNote, Pressable } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { useReveal } from '../../system/secrets/use-reveal.ts';
import { formatCard } from './format-card.ts';
import type { VaultEntry } from './types.ts';

export interface EntryRevealProps {
  readonly entry: VaultEntry;
}

// Shows what an entry holds, after one passkey tap, until you hide it or leave the page.
export function EntryReveal(props: EntryRevealProps): ReactNode {
  const press = useReveal();
  const [shown, setShown] = useState<string | null>(null);
  const word = props.entry.kind === 'card' ? 'card' : 'password';

  // The value stays here until the entry changes. The result, which a cache keeps, says only whether the page
  // could read it.
  const reveal = useMutation({
    mutationFn: async () => {
      const revealed = await runForValue(press, { ref: props.entry.refs[0] ?? '' });

      const value = props.entry.kind === 'card' ? formatCard(revealed.value) : revealed.value;

      setShown(value);

      return value !== null;
    },
    gcTime: 0,
  });

  return (
    <>
      {shown === null ? (
        <Pressable
          disabled={reveal.isPending}
          kind="plain"
          label={`Reveal ${word}`}
          onClick={() => {
            reveal.mutate();
          }}
          size="small"
        />
      ) : (
        <>
          <CodeBlock label={word === 'card' ? 'Card' : 'Password'}>{shown}</CodeBlock>
          <Pressable
            kind="plain"
            label={`Hide ${word}`}
            onClick={() => {
              setShown(null);
            }}
            size="small"
          />
        </>
      )}
      <PressWait press={press} />
      <PressError error={reveal.error}>Nothing is shown.</PressError>
      {reveal.data === false ? (
        <ErrorNote>Nothing is shown. What this entry keeps can’t be read as a card.</ErrorNote>
      ) : null}
    </>
  );
}
