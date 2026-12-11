// This file imports nothing, because release scripts import it by relative path in a job that
// runs no install.

// The images that each release builds, and that a release's manifest holds.
export const sandboxImageKeys = [
  'conversation',
  'fetch',
  'code',
  'codex',
  'computer',
  'render',
  'loop',
] as const;

export type SandboxImageKey = (typeof sandboxImageKeys)[number];

export interface SandboxImageRecord {
  // the registry package, such as nixie-fetch
  readonly repository: string;

  // from the repository root
  readonly dockerfile: string;
}

export const sandboxImageRecords: Readonly<Record<SandboxImageKey, SandboxImageRecord>> = {
  conversation: { repository: 'nixie-conversation', dockerfile: 'guests/conversation/Dockerfile' },
  fetch: { repository: 'nixie-fetch', dockerfile: 'guests/fetch/Dockerfile' },
  code: { repository: 'nixie-code', dockerfile: 'guests/code/Dockerfile' },
  codex: { repository: 'nixie-codex', dockerfile: 'guests/codex/Dockerfile' },
  computer: { repository: 'nixie-computer', dockerfile: 'guests/computer/Dockerfile' },
  render: { repository: 'nixie-render', dockerfile: 'guests/render/Dockerfile' },
  loop: { repository: 'nixie-loop', dockerfile: 'guests/loop/Dockerfile' },
};
