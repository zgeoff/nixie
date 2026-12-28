const reasons: ReadonlyMap<string, string> = new Map([
  ['forget', 'after a forget'],
  ['expiry', 'as some of its words had expired'],
  ['import', 'after an import'],
  ['overflow', 'as it no longer fit the model'],
  ['definitions', 'as its instructions or its tools changed'],
  ['model', 'as its model changed'],
  ['compaction-failed', 'because the assistant could not summarize the conversation'],
  ['output-cap', 'because the model reached its output limit before replying'],
]);

// Where the assistant's context was built again from the recent messages, with why.
export function formatRenewal(reason: string): string {
  const why = reasons.get(reason);
  const line = 'The assistant’s context was built again from the recent messages';

  return why === undefined ? line : `${line}, ${why}`;
}
