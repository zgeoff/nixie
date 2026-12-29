// Why a server that answered with this status did not do what nixie asked, in words for the user.
export function buildStatusReason(status: number, usesKey = false): string {
  if (status >= 500) {
    return `the server answered with status ${status}`;
  }

  if (status === 401 || status === 403) {
    return usesKey ? 'the server rejected its key' : 'the server refused the sign-in';
  }

  return status < 400
    ? 'the server sent nixie to another address, which it never follows'
    : `the server refused the request with status ${status}`;
}
