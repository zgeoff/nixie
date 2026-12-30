// What a card says of an agent whose tools nobody chose.
export function describeEveryTool(hasMemory: boolean): string {
  const every = 'Every tool, with each one nixie gains later';

  return hasMemory ? every : `${every}. Those that need shared memory stay off`;
}
