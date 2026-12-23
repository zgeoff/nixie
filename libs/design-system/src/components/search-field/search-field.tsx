import { css, cx } from '@heynixie/styled-system';
import type { ChangeEvent, ComponentProps, KeyboardEvent } from 'react';
import { useRef } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { Icon } from '../icon/icon.tsx';

const fieldStyles = css({
  '&:has(input:focus), &[data-focus-visible]': {
    outlineColor: 'border.focus',
    outlineOffset: '3',
    outlineStyle: 'solid',
    outlineWidth: '[3px]',
  },
  _phone: { gap: '10', height: '48', paddingInline: '[15px]' },
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'round',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
  display: 'flex',
  gap: '12',
  height: '[52px]',
  paddingInline: '[19px]',
  width: 'full',
});

const iconStyles = css({
  '&:has(+ input:placeholder-shown)': { color: 'text.muted' },
  display: 'flex',
});

const inputStyles = css({
  '&::-webkit-search-cancel-button': { appearance: 'none' },
  _phone: { textStyle: 'fieldPhone' },
  _placeholder: { color: 'text.muted' },
  alignSelf: 'stretch',
  backgroundColor: '[transparent]',
  color: 'text',
  flex: '[1]',
  minWidth: '[0]',
  outline: '[none]',
  textStyle: 'field',
});

// 44 each way to the touch, with the extra pulled back
const clearStyles = css({
  _hoverable: { _hover: { color: 'text' } },
  alignItems: 'center',
  backgroundColor: '[transparent]',
  borderRadius: 'round',
  color: 'text.muted',
  cursor: 'pointer',
  display: 'flex',
  flexShrink: 0,
  height: '44',
  justifyContent: 'center',
  marginInline: '[-12px]',
  padding: '0',
  width: '44',
});

export interface SearchFieldProps extends Omit<
  ComponentProps<'input'>,
  | 'aria-label'
  | 'className'
  | 'defaultValue'
  | 'onChange'
  | 'ref'
  | 'size'
  | 'style'
  | 'type'
  | 'value'
> {
  readonly label: string;
  readonly onSearch: (words: string) => void;
  readonly words: string;
}

export function SearchField(props: SearchFieldProps) {
  const { label, onKeyDown, onSearch, words, ...inputProps } = props;
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onSearch(event.target.value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);

    if (event.key === 'Escape') {
      event.preventDefault();

      onSearch('');
    }
  };

  const handleClear = () => {
    onSearch('');
    inputRef.current?.focus();
  };

  return (
    <div className={fieldStyles}>
      <span className={iconStyles}>
        <Icon name="search" size="22" />
      </span>
      <input
        placeholder={label}
        {...inputProps}
        aria-label={label}
        className={inputStyles}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        ref={inputRef}
        type="search"
        value={words}
      />
      {words !== '' && (
        <button
          aria-label="Clear the search"
          className={cx(clearStyles, focusRingStyles)}
          onClick={handleClear}
          type="button"
        >
          <Icon name="close" size="20" />
        </button>
      )}
    </div>
  );
}
