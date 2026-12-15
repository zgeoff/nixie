// A command rule reads a syntax tree. A destination rule covers a group of tools on a host.
// A temporary target can identify something else on the next call.
export type ToolShape =
  | { readonly kind: 'command'; readonly tool: string; readonly argument: string }
  | { readonly kind: 'temporary'; readonly tools: readonly string[] }
  | { readonly kind: 'destination'; readonly name: string; readonly tools: readonly string[] };

let current: readonly ToolShape[] = [];

// The server sets the list before projections read any earlier proposals.
export const toolShapes = {
  set: (next: readonly ToolShape[]): void => {
    current = next;
  },
  list: (): readonly ToolShape[] => current,
};
