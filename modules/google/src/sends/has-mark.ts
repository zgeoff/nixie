// Whether the marks of nixie's latest changes, as a property holds them, name this one.
export function hasMark(marks: string | undefined, mark: string): boolean {
  return marks?.split(',').includes(mark) === true;
}
