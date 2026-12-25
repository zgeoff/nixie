import type { ReactNode } from 'react';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import type { PrivateWords } from './use-private-words.ts';

export interface PrivateWordsControlProps {
  readonly words: PrivateWords;

  // whether you changed the open words, which hiding them would lose
  readonly areChanged?: boolean;
}

// The button that opens the words the assistant marked private, and closes them again.
export function PrivateWordsControl(props: PrivateWordsControlProps): ReactNode {
  const words = props.words;
  const isKeptOpen = words.opened !== null && props.areChanged === true;

  return (
    <div>
      <button
        className={pageStyles.button}
        disabled={words.isOpening || isKeptOpen}
        onClick={words.opened === null ? words.open : words.close}
        type="button"
      >
        {words.opened === null ? 'Show private' : 'Hide private'}
      </button>
      {isKeptOpen ? (
        <p className={pageStyles.muted}>Undo your change to hide the private words.</p>
      ) : null}
      {words.error === null ? null : (
        <p role="alert">The private words did not load. {describeRequestError(words.error)}</p>
      )}
    </div>
  );
}
