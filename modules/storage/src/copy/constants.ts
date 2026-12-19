// Holds the mark of the copy a store came from, in each file of the copy, outside every owner's
// migrations, so a store opened from a copy can tell until its first start removes it.
export const COPY_MARK_TABLE = 'storage_copy';

// Holds the lines of history a store was on. A restore starts a new line at the seq after the copy,
// because the store it came from may have gone on to other rows under the same seqs.
export const LINES_TABLE = 'storage_lines';
