// Holds the mark of the copy a store came from, in each file of the copy, outside every owner's
// migrations, so a store opened from a copy can tell until its first start removes it.
export const COPY_MARK_TABLE = 'storage_copy';

// Holds, in a copy's data, the mark that the copied store itself still carried, because nothing had
// started on it since its own restore. Putting the copy back brings that mark back.
export const EARLIER_MARK_TABLE = 'storage_earlier_copy';

// Holds the lines of history a store was on. A restore starts a new line at the seq after the copy,
// because the store it came from may have gone on to other rows under the same seqs.
export const LINES_TABLE = 'storage_lines';
