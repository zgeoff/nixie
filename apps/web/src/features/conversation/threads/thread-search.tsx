import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { SearchField } from '../../../system/design/search-field/search-field.tsx';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';

const searchDelayMs = 200;

interface ThreadSearchProps {
  readonly label: string;
  readonly placeholder: string;
  readonly submitLabel: string;
  readonly onSearch: (query: string) => void;
}

export function ThreadSearch(props: ThreadSearchProps): ReactNode {
  const [draft, setDraft] = useState('');
  const nixie = useNixieClient();
  const cancel = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => cancel.current?.(), []);

  return (
    <form
      aria-label={props.label}
      role="search"
      className={css({ minWidth: '0', width: 'full' })}
      onSubmit={(event) => {
        event.preventDefault();
        cancel.current?.();
        props.onSearch(draft.trim());
      }}
    >
      <SearchField
        enterKeyHint="search"
        label={props.label}
        placeholder={props.placeholder}
        submitLabel={props.submitLabel}
        words={draft}
        onSearch={(words) => {
          setDraft(words);
          cancel.current?.();
          const query = words.trim();

          if (query === '') {
            props.onSearch('');

            return;
          }

          cancel.current = nixie.startTimer(() => {
            props.onSearch(query);
          }, searchDelayMs);
        }}
      />
    </form>
  );
}
