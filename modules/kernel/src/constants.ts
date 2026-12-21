export const KERNEL_SHORT_ID_PREFIXES = { action: 'act', question: 'qst' } as const;

// The names the kernel takes: a feature's or a core package's namespace, a subject or operation word,
// and the subject type that joins them.
export const NAMESPACE_NAME = /^[a-z][a-z0-9]*$/u;
export const WORD_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
export const SUBJECT_TYPE_NAME = /^[a-z][a-z0-9]*\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
