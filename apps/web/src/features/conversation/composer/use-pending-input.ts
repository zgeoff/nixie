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
        pendingInput.current = buildPendingInput({
          inputType: event.inputType,
          selectionEnd: element.selectionEnd,
          selectionStart: element.selectionStart,
        });
      },
      { signal: listening.signal },
    );

    return () => {
      listening.abort();
    };
  }, [textBox]);

  return pendingInput;
}
