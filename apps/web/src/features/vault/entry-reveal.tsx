import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { runForValue } from '../../system/act/run-for-value.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useReveal } from '../../system/secrets/use-reveal.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatCard } from './format-card.ts';
import { PasskeyWait } from './passkey-wait.tsx';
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
        <button
          className={pageStyles.button}
          disabled={reveal.isPending}
          onClick={() => {
            reveal.mutate();
          }}
          type="button"
        >
          Reveal {word}
        </button>
      ) : (
        <>
          <output
            className={css({
              display: 'block',
              width: 'full',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              fontFamily: 'mono',
              padding: '12px',
              backgroundColor: 'bg.slip',
              borderRadius: 'panelField',
            })}
            aria-label={word === 'card' ? 'Card' : 'Password'}
          >
            {shown}
          </output>
          <button
            className={pageStyles.button}
            onClick={() => {
              setShown(null);
            }}
            type="button"
          >
            Hide {word}
          </button>
        </>
      )}
      <PasskeyWait press={press} />
      {reveal.isError ? (
        <p role="alert">{describePressError('Nothing is shown.', reveal.error)}</p>
      ) : null}
      {reveal.data === false ? (
        <p role="alert">Nothing is shown. What this entry keeps can’t be read as a card.</p>
      ) : null}
    </>
  );
}
