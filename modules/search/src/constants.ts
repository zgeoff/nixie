// The name of the derived attachment that holds a source event's vectors.
export const VECTORS_NAME = 'search.vectors';

// The layout of stored vector bytes. Change it with the layout, so start loads no row it can't read.
export const VECTOR_FORMAT = 'int8-256';

// The encoder's model is trained so that its first numbers carry most of a vector's meaning. Each
// stored number is an int8 over this range of the normalised value.
export const STORED_WIDTH = 256;
export const STORED_RANGE = 0.3;
export const STORED_MAX = 127;

// How many subjects one round of encode work takes, so a long backlog never holds the worker for
// long.
export const ENCODE_BATCH_SUBJECTS = 16;

// How many subjects one read transaction checks for stored vectors. The store runs reads and writes
// in turn on one connection, so a load of a large store reads in short turns and lets writes in.
export const LOAD_BATCH_SUBJECTS = 32;
export const ENCODE_EVERY_MS = 2000;

// After a failed open, the next waits this long, doubling up to the cap.
export const OPEN_RETRY_FIRST_MS = 5000;
export const OPEN_RETRY_MAX_MS = 300_000;
