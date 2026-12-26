export interface HeldKeys {
  // Lifts every key that is down, and returns what presses the modifiers among them again.
  readonly lift: () => () => void;
  readonly stop: () => void;
}

type HeldKey = Pick<KeyboardEventInit, 'code' | 'key' | 'location'>;

const MODIFIERS: ReadonlySet<string> = new Set(['Alt', 'AltGraph', 'Control', 'Meta', 'Shift']);

// Knows which keys are down in the element, and lifts them there as a person would, so the viewer
// inside sends each one up as the key it sent down. It also keeps the keys of a paste from the viewer.
export function startHeldKeys(target: HTMLElement): HeldKeys {
  const held = new Map<string, HeldKey>();
  const listening = new AbortController();

  const options = { capture: true, signal: listening.signal };

  // On the canvas that has the keyboard, which is the one place the viewer listens.
  const dispatch = (kind: 'keydown' | 'keyup', key: HeldKey): void => {
    target.querySelector('canvas')?.dispatchEvent(new KeyboardEvent(kind, key));
  };

  const lift = (): (() => void) => {
    const lifted = [...held.values()];

    for (const key of lifted) {
      dispatch('keyup', key);
    }

    held.clear();

    return () => {
      for (const key of lifted) {
        if (key.key !== undefined && MODIFIERS.has(key.key)) {
          dispatch('keydown', key);
        }
      }
    };
  };

  const hearKeyDown = (event: KeyboardEvent): void => {
    // The paste event brings the text of this chord.
    if (isPasteChord(event)) {
      event.stopPropagation();

      return;
    }

    held.set(event.code, { code: event.code, key: event.key, location: event.location });
  };

  const hearKeyUp = (event: KeyboardEvent): void => {
    held.delete(event.code);
  };

  target.addEventListener('keydown', hearKeyDown, options);
  target.addEventListener('keyup', hearKeyUp, options);

  // The release of a key goes to whatever has the keyboard by then.
  target.addEventListener(
    'focusout',
    () => {
      lift();
    },
    options,
  );

  return {
    lift,
    stop: () => {
      listening.abort();
    },
  };
}

function isPasteChord(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v';
}
