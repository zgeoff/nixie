const before = 'Do you want a later backup from storage instead? Restore it before you resume, ';
const guide = 'as the backup guide says';

const after =
  '. Soon after you resume, nixie replaces the keys in storage, and the later backups there can never be opened again.';

// What the first backup after a resume does. The web client makes a link of the guide's words, and the
// host prints the whole text.
export const resumeWarning = { before, guide, after, text: `${before}${guide}${after}` };
