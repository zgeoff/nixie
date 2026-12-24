import type { InputOf } from '@heynixie/contract';

// What the form holds, as typed.
export interface ServerDraft {
  readonly name: string;
  readonly url: string;
  readonly about: string;
  readonly within: string;
  readonly access: 'key' | 'sign-in';
  readonly key: string;
  readonly clientID: string;

  // With a space between them.
  readonly scopes: string;
}

// What nixie is asked for. A change leaves out an empty key, so that nixie keeps the one it has.
export function buildConnectInput(draft: ServerDraft, isChange: boolean): InputOf<'mcp.connect'> {
  const isKeyKept = isChange && draft.key.trim() === '';

  const access =
    draft.access === 'sign-in'
      ? { signIn: { clientID: draft.clientID, scopes: draft.scopes.split(/\s+/u).filter(Boolean) } }
      : { key: draft.key };

  return {
    server: draft.name.trim(),
    url: draft.url,
    ...(draft.about.trim() === '' ? {} : { about: draft.about }),
    ...(draft.within.trim() === '' ? {} : { within: draft.within }),
    ...(draft.access === 'key' && isKeyKept ? {} : access),
    ...(isChange ? { replaces: true as const } : {}),
  };
}
