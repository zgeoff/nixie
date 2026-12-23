import { css } from '@heynixie/styled-system';
import type { ChangeEvent, ComponentProps, KeyboardEvent } from 'react';
import { useState } from 'react';
import { Icon } from '../icon/icon.tsx';

const fieldStyles = css({
  '&:has(input:focus), &[data-focus-visible]': {
    outlineColor: 'border.focus',
    outlineOffset: '3',
    outlineStyle: 'solid',
    outlineWidth: '[3px]',
  },
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'round',
  borderStyle: 'solid',
  borderWidth: 'block',
  boxShadow: '[inset 0 0 0 0.25px {colors.border.slip}]',
  display: 'flex',
  gap: '10',
  height: '46',
  paddingInline: '16',
  width: 'full',
});

const inputStyles = css({
  '&::-webkit-search-cancel-button': { appearance: 'none' },
  _placeholder: { color: 'text.muted' },
  backgroundColor: '[transparent]',
  color: 'text',
  flex: '[1]',
  minWidth: '[0]',
  outline: '[none]',
  textStyle: 'field',
});

export interface SearchFieldProps extends Omit<
  ComponentProps<'input'>,
  'aria-label' | 'className' | 'onChange' | 'size' | 'style' | 'type' | 'value'
> {
  readonly defaultValue?: string;
  readonly label: string;
  readonly onSearch: (words: string) => void;
}

export function SearchField(props: SearchFieldProps) {
  const { defaultValue = '', label, onKeyDown, onSearch, ...inputProps } = props;
  const [words, setWords] = useState(defaultValue);

  const handleWords = (next: string) => {
    setWords(next);
    onSearch(next);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleWords(event.target.value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);

    if (event.key === 'Escape') {
      event.preventDefault();

      handleWords('');
    }
  };

  return (
    <div className={fieldStyles}>
      <Icon name="search" size="22" />
      <input
        placeholder={label}
        {...inputProps}
        aria-label={label}
        className={inputStyles}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        type="search"
        value={words}
      />
    </div>
  );
}
