import { useSyncExternalStore } from 'react';

export interface TranscriptSwitchState {
  readonly isOn: boolean;
  readonly setOn: (isOn: boolean) => void;
}

// The switch is kept on this device only, so each device starts with it off.
export function useTranscriptSwitch(): TranscriptSwitchState {
  const isOn = useSyncExternalStore(subscribeToTranscriptSwitch, isTranscriptSwitchOn, () => false);

  return { isOn, setOn: writeTranscriptSwitch };
}

// A storage event reaches only the other tabs, so this tab announces its own writes with this one.
const changeEvent = 'nixie:show-transcript-change';

function subscribeToTranscriptSwitch(onChange: () => void): () => void {
  globalThis.addEventListener('storage', onChange);
  globalThis.addEventListener(changeEvent, onChange);

  return () => {
    globalThis.removeEventListener('storage', onChange);
    globalThis.removeEventListener(changeEvent, onChange);
  };
}

const storageKey = 'nixie.show-transcript';

function isTranscriptSwitchOn(): boolean {
  return globalThis.localStorage.getItem(storageKey) === 'on';
}

function writeTranscriptSwitch(isOn: boolean): void {
  if (isOn) {
    globalThis.localStorage.setItem(storageKey, 'on');
  } else {
    globalThis.localStorage.removeItem(storageKey);
  }

  globalThis.dispatchEvent(new Event(changeEvent));
}
