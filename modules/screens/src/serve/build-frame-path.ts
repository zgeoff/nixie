// The address of one file under a ticket, below /rpc/pages/screens/.
export function buildFramePath(ticket: string, path: string): string {
  return [ticket, ...path.split('/').map((part) => encodeURIComponent(part))].join('/');
}
