interface RefusalFacts {
  readonly code: string;
  readonly message: string;
  readonly report?: unknown;
}

// The text an action keeps for a refusal: the code, the sentence and, when the guest sent one, the
// fill report, which names each field and why it was or was not filled and never holds a value
export function formatRefusalReason(refused: RefusalFacts): string {
  const head = `${refused.code}: ${refused.message}`;

  return refused.report === undefined || refused.report === null
    ? head
    : `${head}. Report: ${JSON.stringify(refused.report)}`;
}
