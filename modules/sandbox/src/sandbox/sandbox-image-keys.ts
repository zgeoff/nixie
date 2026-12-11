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
] as const;

// The images that a manifest may hold and no release builds yet. A test build names one from a
// locally built image or bundle.
export const unreleasedImageKeys = ['loop'] as const;

export type ReleasedImageKey = (typeof sandboxImageKeys)[number];

export type SandboxImageKey = ReleasedImageKey | (typeof unreleasedImageKeys)[number];

// Every key a sandbox manifest may hold.
export const manifestImageKeys: readonly SandboxImageKey[] = [
  ...sandboxImageKeys,
  ...unreleasedImageKeys,
];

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
