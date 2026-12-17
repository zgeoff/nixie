export function done<Output>(value: Output) {
  return { kind: 'done', value } as const;
}
