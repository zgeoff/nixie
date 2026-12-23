import type { ReactNode } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import type { PrivateWords } from './use-private-words.ts';

export interface PrivateWordsControlProps {
  readonly words: PrivateWords;
}

// The button that opens the words the assistant marked private, and closes them again.
export function PrivateWordsControl(props: PrivateWordsControlProps): ReactNode {
  const words = props.words;

  return (
    <div>
      <button
        className={pageStyles.button}
        disabled={words.isOpening}
        onClick={words.opened === null ? words.open : words.close}
        type="button"
      >
        {words.opened === null ? 'Show private' : 'Hide private'}
      </button>
      {words.error === null ? null : (
        <p role="alert">The private words did not load. {describeCallError(words.error)}</p>
      )}
    </div>
  );
}
