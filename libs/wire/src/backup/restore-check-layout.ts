// nixie writes the request into `restore-check`. The backup job writes the copies and the outcome
// into `restore-check-fetch`, so a late job never writes into a folder of nixie's. An outcome is
// named for its request, so one that a late job writes for a replaced request is never read.
export const restoreCheckLayout = {
  directory: 'restore-check',
  request: 'request.json',
  fetchDirectory: 'restore-check-fetch',
  copies: 'copies',
  outcome: (requestedAt: number): string => `outcome-${String(requestedAt)}.json`,

  // nixie's record of the newest check; it sits in the staging folder, beside the folders
  record: 'restore-check-record.json',
} as const;
