export const KERNEL_SHORT_ID_PREFIXES = { action: 'act', question: 'qst' } as const;

// The names the kernel takes: a feature's or a core package's namespace, a subject or operation word,
// and the subject type that joins them.
export const NAMESPACE_NAME = /^[a-z][a-z0-9]*$/u;
export const WORD_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
export const SUBJECT_TYPE_NAME = /^[a-z][a-z0-9]*\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

// On a node of a field schema: what the zod type does that JSON Schema can't say. 'narrows' refuses
// some of what the node takes; 'anything' may also take what the node refuses.
export const UNSEEN_KEYWORD = 'nixie:unseen';

// The check that notes a file while a type parses, which refuses nothing.
export const FILE_NOTE_CHECK = 'nixie:file';
