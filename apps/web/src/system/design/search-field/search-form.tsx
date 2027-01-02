import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { SearchField } from './search-field.tsx';
import type { SearchFieldProps } from './search-field.tsx';

interface SearchFormProps extends Omit<SearchFieldProps, 'onSubmit'> {
  readonly onSubmit: () => void;
  readonly formLabel?: string;
}

export function SearchForm(props: SearchFormProps): ReactNode {
  const { formLabel, onSubmit, ...field } = props;

  return (
    <form
      aria-label={formLabel ?? field.label}
      role="search"
      className={css({ minWidth: '0', width: 'full' })}
      onSubmit={(event) => {
        event.preventDefault();

        onSubmit();
      }}
    >
      <SearchField enterKeyHint="search" {...field} />
    </form>
  );
}
