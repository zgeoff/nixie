import type { CoreSandboxKind, SandboxKind } from '../types';

export interface SandboxKindRule {
  readonly egress: 'none' | 'public' | 'allow';
  readonly hasModelGrant: boolean;
  readonly toolRoute: boolean;

  // whether a sandbox of the kind holds grants beyond the model's, to the hosts that its egress allows
  readonly hasExtraGrants?: boolean;
}

const coreSandboxKinds: Readonly<Record<CoreSandboxKind, SandboxKindRule>> = {
  conversation: { egress: 'none', hasModelGrant: true, toolRoute: true },
  activity: { egress: 'none', hasModelGrant: true, toolRoute: false },
  checker: { egress: 'none', hasModelGrant: true, toolRoute: false },
  worker: { egress: 'none', hasModelGrant: true, toolRoute: true },
  code_run: { egress: 'none', hasModelGrant: false, toolRoute: false },
  fetch: { egress: 'public', hasModelGrant: false, toolRoute: false },
  computer: { egress: 'public', hasModelGrant: false, toolRoute: false },
  browser: { egress: 'public', hasModelGrant: false, toolRoute: false },
  shell: { egress: 'public', hasModelGrant: false, toolRoute: false },
};

let added: Readonly<Record<string, SandboxKindRule>> = {};

// The rule of each kind of sandbox. The server sets the kinds that features add at the start of each
// server, before any part starts, and a kind stays listed while its feature is off, so a stored spec
// of it still parses.
export const sandboxKinds = {
  set: (next: Readonly<Record<string, SandboxKindRule>>): void => {
    added = next;
  },
  has: (kind: string): boolean =>
    Object.hasOwn(coreSandboxKinds, kind) || Object.hasOwn(added, kind),
  get: (kind: SandboxKind): SandboxKindRule => {
    const rule = Object.hasOwn(added, kind) ? added[kind] : findCoreRule(kind);

    if (rule === undefined) {
      throw new Error(`no sandbox kind ${kind} is listed`);
    }

    return rule;
  },
};

function findCoreRule(kind: string): SandboxKindRule | undefined {
  return Object.entries(coreSandboxKinds).find(([name]) => name === kind)?.[1];
}
