import type { ServerLine } from '../types.ts';

// Why a server that answered with this status did not do what nixie asked, in words for the user.
export function buildStatusReason(status: number, access: ServerLine['access']): string {
  if (status >= 500) {
    return `the server answered with status ${status}`;
  }

  if (status === 401 || status === 403) {
    return access === 'key' ? 'the server refused the key' : 'the server refused the sign-in';
  }

  return status < 400
    ? 'the server sent nixie to another address, which it never follows'
    : `the server refused the request with status ${status}`;
}
