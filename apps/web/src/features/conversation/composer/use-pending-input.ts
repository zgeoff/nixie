import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { buildPendingInput } from './build-pending-input.ts';
import type { PendingInput } from './types.ts';

// React's onBeforeInput is a synthetic event without inputType, so this listens on the element itself.
export function usePendingInput(
  textBox: RefObject<HTMLTextAreaElement | null>,
): RefObject<PendingInput | undefined> {
  const pendingInput = useRef<PendingInput | undefined>(undefined);

  useEffect(() => {
    const element = textBox.current;

    const listening = new AbortController();

    element?.addEventListener(
      'beforeinput',
      (event) => {
        const pending = buildPendingInput({
          inputType: event.inputType,
          selectionEnd: element.selectionEnd,
          selectionStart: element.selectionStart,
        });

        pendingInput.current = pending;

        // The change comes in the same task or never, as with a Backspace at the start. Kept any
        // longer, the event would explain a later change that it didn't make.
        setTimeout(() => {
          if (pendingInput.current === pending) {
            pendingInput.current = undefined;
          }
        }, 0);
      },
      { signal: listening.signal },
    );

    return () => {
      listening.abort();
    };
  }, [textBox]);

  return pendingInput;
}
