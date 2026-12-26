import type { ImportedLink, NotebookPlan } from '../types';

interface MissingItems {
  readonly memory: ReadonlySet<string>;
  readonly moment: ReadonlySet<string>;
}

// Keep each skipped link's record with its source note so forgetting the note erases it.
export function pickReachableLinks(plan: NotebookPlan, missing: MissingItems): NotebookPlan {
  const isMissing = (link: ImportedLink) =>
    (link.to.kind === 'memory' && missing.memory.has(link.to.itemID)) ||
    (link.to.kind === 'moment' && missing.moment.has(link.to.momentID));

  const skipped = plan.links.filter(isMissing);

  if (skipped.length === 0) {
    return plan;
  }

  // a forgotten note lost its rows in v1
  const excluded = (['memory', 'moment'] as const).flatMap((kind) => {
    const rows = skipped.filter((link) => !link.isForgotten && link.to.kind === kind).length;

    return rows === 0
      ? []
      : [
          {
            table: 'notebook_links',
            rows,
            reason:
              kind === 'memory'
                ? 'links to v1 memories that the import left out'
                : 'links to v1 moments that the import left out',
          },
        ];
  });

  return {
    ...plan,
    links: plan.links.filter((link) => !isMissing(link)),
    notes: plan.notes.map((note) => ({
      ...note,
      excludedLinkSequences: [
        ...note.excludedLinkSequences,
        ...skipped.flatMap((link) =>
          link.fromNoteID === note.noteID && link.sequence !== null ? [link.sequence] : [],
        ),
      ],
    })),
    excluded: [...plan.excluded, ...excluded],
  };
}
