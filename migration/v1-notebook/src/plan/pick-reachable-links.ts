import type { ImportedLink, NotebookPlan } from '../types';

// The plan without the links to v1 memories that the import left out. The record of each stays with
// the note the link starts from, so forgetting that note erases it.
export function pickReachableLinks(
  plan: NotebookPlan,
  missingItemIDs: ReadonlySet<string>,
): NotebookPlan {
  const isMissing = (link: ImportedLink) =>
    link.to.kind === 'memory' && missingItemIDs.has(link.to.itemID);

  const missing = plan.links.filter(isMissing);

  if (missing.length === 0) {
    return plan;
  }

  // a forgotten note lost its rows in v1
  const rows = missing.filter((link) => !link.isForgotten).length;

  return {
    ...plan,
    links: plan.links.filter((link) => !isMissing(link)),
    notes: plan.notes.map((note) => ({
      ...note,
      excludedLinkSequences: [
        ...note.excludedLinkSequences,
        ...missing.flatMap((link) =>
          link.fromNoteID === note.noteID && link.sequence !== null ? [link.sequence] : [],
        ),
      ],
    })),
    excluded:
      rows === 0
        ? plan.excluded
        : [
            ...plan.excluded,
            {
              table: 'notebook_links',
              rows,
              reason: 'links to v1 memories that the import left out',
            },
          ],
  };
}
