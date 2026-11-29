// The names inside the restore-check folder, which sits in the staging folder. nixie writes the
// request, the backup job fetches the newest backup pair into `copies` and writes the outcome, and
// nixie checks the copies and removes the folder.
export const restoreCheckLayout = {
  directory: 'restore-check',
  request: 'request.json',
  copies: 'copies',
  outcome: 'outcome.json',
} as const;
