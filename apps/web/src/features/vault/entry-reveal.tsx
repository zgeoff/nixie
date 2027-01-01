import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { runForValue } from '../../system/act/run-for-value.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useReveal } from '../../system/secrets/use-reveal.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatCard } from './format-card.ts';
import { PasskeyWait } from './passkey-wait.tsx';
import type { VaultEntry } from './types.ts';

export interface EntryRevealProps {
  readonly entry: VaultEntry;

  // The password, or the number, the expiry and the code of a card. null while they are hidden.
  readonly shown: string | null;
  readonly onShown: (shown: string | null) => void;
}

// Shows what an entry holds, after one passkey tap, until you hide it or leave the page.
export function EntryReveal(props: EntryRevealProps): ReactNode {
  const press = useReveal();
  const word = props.entry.kind === 'card' ? 'card' : 'password';

  // The value goes to the state of the row. The result, which a cache keeps, says only whether the page
  // could read it.
  const reveal = useMutation({
    mutationFn: async () => {
      const revealed = await runForValue(press, { ref: props.entry.refs[0] ?? '' });

      const shown = props.entry.kind === 'card' ? formatCard(revealed.value) : revealed.value;

      props.onShown(shown);

      return shown !== null;
    },
    gcTime: 0,
  });

  return (
    <>
      {props.shown === null ? (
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
            {props.shown}
          </output>
          <button
            className={pageStyles.button}
            onClick={() => {
              props.onShown(null);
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
