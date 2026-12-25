// The name of each part that a check of nixie's own reports on.
const partNames = new Map([
  ['store', 'Database'],
  ['disk', 'Disk'],
  ['files', 'Files'],
  ['sandboxes', 'Sandbox host'],
  ['backups', 'Backups'],
  ['turns', 'The assistant’s turns'],
  ['models', 'Model keys'],
  ['prompts', 'Instructions'],
  ['work', 'Background work'],
]);

// A part with no name here shows the name that its check gave it.
export function formatPartName(part: string): string {
  return partNames.get(part) ?? part;
}
