// Holds the mark of the copy a store came from, in each file of the copy, outside every owner's
// migrations, so a store opened from a copy can tell until its first start removes it.
export const COPY_MARK_TABLE = 'storage_copy';

// A table that a backup from an earlier release can hold, with an older mark. A restore drops it.
export const EARLIER_MARK_TABLE = 'storage_earlier_copy';

// Holds the lines of history a store was on. A restore starts a new line at the seq after the copy,
// because the store it came from may have gone on to other rows under the same seqs.
export const LINES_TABLE = 'storage_lines';
