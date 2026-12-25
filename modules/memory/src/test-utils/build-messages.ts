import { defineFeature } from '@heynixie/kernel';

// Stands in for the threads service, with messages that a memory item can cite.
export function buildMessages() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'threads',
    subjects: {
      thread: { shortIDPrefix: 'thr', forget: 'plain' },
      message: { shortIDPrefix: 'mes', forget: 'plain' },
    },
    migrations: [],
  });

  // The log takes only kinds a projection lists; messages keep no table of their own here.
  const sent = kit.projection({
    name: 'sent',
    version: 1,
    kinds: ['threads.message-sent'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  return kit.feature({ operations: {}, projections: [sent] });
}
