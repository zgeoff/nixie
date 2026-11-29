// nixie writes the request into `restore-check`. The backup job writes the copies and the outcome
// into `restore-check-fetch`, so a late job never writes into a folder of nixie's.
export const restoreCheckLayout = {
  directory: 'restore-check',
  request: 'request.json',
  fetchDirectory: 'restore-check-fetch',
  copies: 'copies',
  outcome: 'outcome.json',

  // nixie's record of the newest check; it sits in the staging folder, beside the folders
  record: 'restore-check-record.json',
} as const;
