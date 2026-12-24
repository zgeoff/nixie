// The field mark on an output field that holds text from outside nixie, such as a program's
// output.
export const OUTSIDE_TEXT_MARK = 'outside-text';
export const FILE_SUBJECT_TYPE = 'files.file';

// The marks of fields where a model writes text for a stored value: a short ID, or a time.
export const TEXT_MARKS: readonly string[] = ['id', 'time', 'subject'];
