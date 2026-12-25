import { PlaceRefusedError } from '@heynixie/kernel';

// Whether nixie itself refused the connection for good, such as by a rule, and the service did not
// drop it. An adapter may wrap the refusal in an error of its own. A refusal that can clear, such as a
// name that does not resolve now, is a drop like any other.
export function isRuledOut(error: unknown): boolean {
  if (error instanceof PlaceRefusedError) {
    return !error.canClear;
  }

  return error instanceof Error && error.cause !== undefined && isRuledOut(error.cause);
}
