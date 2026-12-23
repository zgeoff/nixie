// A value holds something that no words can show, such as a time past the last date there is. Reading
// it again gives the same, where a read that failed may work the next time.
export class UnwordableError extends Error {
  override readonly name = 'UnwordableError';
}
