// The marks with one more at the end. The oldest go when they no longer fit in mostChars.
export function addMark(marks: string | undefined, mark: string, mostChars: number): string {
  const every = [...(marks?.split(',') ?? []), mark].filter((one) => one !== '');
  const count = Math.floor((mostChars + 1) / (mark.length + 1));

  return every.slice(-count).join(',');
}
