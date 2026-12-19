import type { Check, Ruling } from './types.ts';

export const RULING_MEANING = {
  new: { allow: 'prepare and apply', ask: 'raise a question', deny: 'refuse' },
  answer: { allow: 'prepare and apply', ask: 'apply: this answer is the ask', deny: 'refuse' },
  attempt: {
    allow: 'attempt',
    ask: 'attempt if answered since, else raise a question',
    deny: 'abandon',
  },
} as const satisfies Record<Check['kind'], Record<Ruling['kind'], string>>;

export const KERNEL_SHORT_ID_PREFIXES = { action: 'act', question: 'qst' } as const;

// The names the kernel takes: a feature's or a core package's namespace, a subject or operation word,
// and the subject type that joins them.
export const NAMESPACE_NAME = /^[a-z][a-z0-9]*$/u;
export const WORD_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
export const SUBJECT_TYPE_NAME = /^[a-z][a-z0-9]*\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
