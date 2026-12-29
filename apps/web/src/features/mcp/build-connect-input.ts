import type { InputOf } from '@heynixie/contract';

// What the form holds, as typed.
export interface ServerDraft {
  readonly name: string;
  readonly url: string;
  readonly about: string;
  readonly within: string;
  readonly key: string;
  readonly clientID: string;

  // With a space between them.
  readonly scopes: string;
}

// What nixie is asked for, without the parts that the user left empty.
export function buildConnectInput(draft: ServerDraft, isChange: boolean): InputOf<'mcp.connect'> {
  return {
    server: draft.name.trim(),
    url: draft.url,
    ...(draft.about.trim() === '' ? {} : { about: draft.about }),
    ...(draft.within.trim() === '' ? {} : { within: draft.within }),
    ...(draft.key.trim() === '' ? {} : { key: draft.key }),
    ...(draft.clientID.trim() === ''
      ? {}
      : {
          signIn: { clientID: draft.clientID, scopes: draft.scopes.split(/\s+/u).filter(Boolean) },
        }),
    ...(isChange ? { replaces: true as const } : {}),
  };
}
