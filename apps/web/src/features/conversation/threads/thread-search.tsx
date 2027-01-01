import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { SearchField } from '../../../system/design/search-field/search-field.tsx';

interface ThreadSearchProps {
  readonly label: string;
  readonly placeholder: string;
  readonly submitLabel: string;
  readonly onSearch: (query: string) => void;
}

export function ThreadSearch(props: ThreadSearchProps): ReactNode {
  const [draft, setDraft] = useState('');

  return (
    <form
      aria-label={props.label}
      role="search"
      className={css({ minWidth: '0', width: 'full' })}
      onSubmit={(event) => {
        event.preventDefault();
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

          if (words.trim() === '') {
            props.onSearch('');
          }
        }}
      />
    </form>
  );
}
