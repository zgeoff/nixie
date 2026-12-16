import { useSyncExternalStore } from 'react';

export interface OwnerToken {
  readonly token: string | null;
  readonly setToken: (token: string) => void;
  readonly clearToken: () => void;
}

// The tab keeps the owner's token until it closes, so a reload stays signed in and a closed tab
// leaves nothing behind.
export function useOwnerToken(): OwnerToken {
  const token = useSyncExternalStore(subscribeToToken, readToken);

  return { token, setToken: writeToken, clearToken: removeToken };
}

const changeEvent = 'nixie:owner-token-change';

function subscribeToToken(onChange: () => void): () => void {
  globalThis.addEventListener(changeEvent, onChange);

  return () => {
    globalThis.removeEventListener(changeEvent, onChange);
  };
}

const storageKey = 'nixie.ownerToken';

function readToken(): string | null {
  return globalThis.sessionStorage.getItem(storageKey);
}

function writeToken(token: string): void {
  globalThis.sessionStorage.setItem(storageKey, token);
  globalThis.dispatchEvent(new Event(changeEvent));
}

function removeToken(): void {
  globalThis.sessionStorage.removeItem(storageKey);
  globalThis.dispatchEvent(new Event(changeEvent));
}
