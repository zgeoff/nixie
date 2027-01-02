import type { ComponentProps } from 'react';
import { useState } from 'react';

// A browser takes the focus off a button that turns off, and a keyboard then starts again at the top
// of the page. One that has the focus as it turns off keeps it and refuses each press until the focus
// moves on.
export function PressButton(props: ComponentProps<'button'>) {
  const { disabled = false, onBlur, onClick, onFocus, ...buttonProps } = props;
  const [hasFocus, setHasFocus] = useState(false);
  const isHeld = disabled && hasFocus;

  return (
    <button
      type="button"
      {...buttonProps}
      aria-disabled={isHeld ? true : buttonProps['aria-disabled']}
      disabled={disabled && !hasFocus}
      onBlur={(event) => {
        // A window that loses the focus keeps the button as its active element.
        if (event.currentTarget.ownerDocument.activeElement !== event.currentTarget) {
          setHasFocus(false);
        }

        onBlur?.(event);
      }}
      onClick={(event) => {
        if (isHeld) {
          event.preventDefault();
          event.stopPropagation();
        } else {
          onClick?.(event);
        }
      }}
      onFocus={(event) => {
        setHasFocus(true);
        onFocus?.(event);
      }}
    />
  );
}
