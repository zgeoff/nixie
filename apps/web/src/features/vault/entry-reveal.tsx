import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { runForValue } from '../../system/act/run-for-value.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useReveal } from '../../system/secrets/use-reveal.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { PasskeyWait } from './passkey-wait.tsx';
import type { VaultEntry } from './types.ts';

export interface EntryRevealProps {
  readonly entry: VaultEntry;

  // The password, or the number, the expiry and the code of a card. null while they are hidden.
  readonly shown: string | null;
  readonly onShown: (shown: string | null) => void;
}

// Shows what an entry holds until you hide it or leave the page. Each value takes its own passkey tap,
// so a card takes one for each of its three.
export function EntryReveal(props: EntryRevealProps): ReactNode {
  const press = useReveal();
  const word = props.entry.kind === 'card' ? 'card' : 'password';

  // The values go to the state of the row, and never into the result, which a cache keeps.
  const reveal = useMutation({
    mutationFn: async () => {
      const values: string[] = [];

      for (const ref of props.entry.refs) {
        const revealed = await runForValue(press, { ref });

        values.push(revealed.value);
      }

      props.onShown(values.join(' · '));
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
          <output aria-label={word === 'card' ? 'Card' : 'Password'}>{props.shown}</output>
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
    </>
  );
}
