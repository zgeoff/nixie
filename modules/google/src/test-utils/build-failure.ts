// An error in the form that Google's APIs answer with.
export function buildFailure(status: number, reason: string): Response {
  return Response.json({ error: { code: status, errors: [{ reason }] } }, { status });
}
