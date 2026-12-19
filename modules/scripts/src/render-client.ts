import type { ToolHolder } from '@heynixie/agent';

// The operations that a script of this thread may use, with the input and output of each. A stand-in
// for the generated types and the prompting, which nobody has designed.
export function renderClient(thread: ToolHolder): string {
  return thread.capability
    .list()
    .filter((listing) => !listing.operation.startsWith('scripts.'))
    .map((listing) => {
      const [area = '', action = ''] = listing.operation.split('.').map((part) => toCamel(part));

      return `nixie.${area}.${action}(${JSON.stringify(listing.input)}): ${JSON.stringify(listing.output)}`;
    })
    .join('\n');
}

function toCamel(name: string): string {
  return name.replaceAll(/-[a-z]/gu, (found) => found.slice(1).toUpperCase());
}
