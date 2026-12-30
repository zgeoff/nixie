import { toSentenceStart } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, Actor, SubjectRef } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import { threads } from '@heynixie/threads';
import { NOTE_SUBJECT_TYPE } from './constants.ts';
import { noteForgotten } from './messages/note-forgotten.ts';
import { NOTEBOOK_NOTES } from './notes/notebook-notes.ts';
import { buildFind } from './operations/reads/build-find.ts';
import { buildListBrokenLinks } from './operations/reads/build-list-broken-links.ts';
import { buildList } from './operations/reads/build-list.ts';
import { buildRead } from './operations/reads/build-read.ts';
import { buildVersions } from './operations/reads/build-versions.ts';
import { buildWalk } from './operations/reads/build-walk.ts';
import { buildChangeState } from './operations/writes/build-change-state.ts';
import { buildEditChecklist } from './operations/writes/build-edit-checklist.ts';
import { buildEdit } from './operations/writes/build-edit.ts';
import { buildForget } from './operations/writes/build-forget.ts';
import { buildLink } from './operations/writes/build-link.ts';
import { buildMarkSystem } from './operations/writes/build-mark-system.ts';
import { buildUnlink } from './operations/writes/build-unlink.ts';
import { buildWrite } from './operations/writes/build-write.ts';
import { countLinksTo } from './ports/count-links-to.ts';
import { readLinksTo } from './ports/read-links-to.ts';
import { readNoteText } from './ports/read-note-text.ts';
import { readAsker } from './reads/read-asker.ts';
import { readNoteRow } from './reads/read-note-row.ts';
import { buildRetireWorker } from './retire/build-retire-worker.ts';
import { NOTEBOOK_MIGRATIONS } from './schema/notebook-migrations.ts';
import { NOTE_TEXTS } from './search/note-texts.ts';
import { buildNotebookProjection } from './state/build-notebook-projection.ts';
import type { NotebookOptions, NotebookParts, NotebookTables } from './types.ts';

// The assistant's notes and checklists, with a version for each edit and typed links. The user reads
// them and forgets them. Each call builds its own kit, so every host
// installs a fresh notebook.
export function notebook(options: NotebookOptions) {
  const kit = defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
    migrations: [...NOTEBOOK_NOTES.migrations, ...NOTEBOOK_MIGRATIONS],
    uses: {
      search: search.use(NOTE_TEXTS),
      messages: threads.messages.use({ forgotten: noteForgotten }),
    },
  });

  const parts: NotebookParts = {
    ...options,
    search: kit.uses.search,
    writeForgottenNews: async (tx, note) => {
      await kit.uses.messages.deliver(tx.wired, options.threadID, 'forgotten', {
        key: `forgotten/${note.noteID}`,
        value: { shortID: note.shortID, ownerName: toSentenceStart(options.ownerName) },
        wake: false,
      });
    },
  };

  const feature = kit.feature({
    about: 'write, link, find and retire notes in the notebook.',
    operations: {
      'notebook.write': kit.operation(buildWrite(parts)),
      'notebook.edit': kit.operation(buildEdit(parts)),
      'notebook.edit-checklist': kit.operation(buildEditChecklist(parts)),
      'notebook.read': kit.operation(buildRead(parts)),
      'notebook.list': kit.operation(buildList(parts)),
      'notebook.find': kit.operation(buildFind(parts)),
      'notebook.versions': kit.operation(buildVersions(parts)),
      'notebook.mark-system': kit.operation(buildMarkSystem(parts)),
      'notebook.link': kit.operation(buildLink(parts)),
      'notebook.unlink': kit.operation(buildUnlink(parts)),
      'notebook.walk': kit.operation(buildWalk(parts)),
      'notebook.list-broken-links': kit.operation(buildListBrokenLinks(parts)),
      'notebook.retire': kit.operation(buildChangeState('retire', parts)),
      'notebook.restore': kit.operation(buildChangeState('restore', parts)),
      'notebook.forget': kit.operation(buildForget(parts)),
    },
    projections: [
      kit.projection(NOTEBOOK_NOTES.projection),
      kit.projection(buildNotebookProjection()),
    ],
    workers: [kit.worker(buildRetireWorker())],
  });

  return {
    feature,

    // What links to the items of another feature, such as memory's.
    readLinksTo: kit.readPort((tx, action: ActionOrigin, items: readonly SubjectRef[]) =>
      readLinksTo(tx, parts, action, items),
    ),

    // How many notes dispute or replace each, for a turn's context, which may not read notes.
    countLinksTo: kit.readPort((tx, action: ActionOrigin, items: readonly SubjectRef[]) =>
      countLinksTo(tx, parts, { action, items }),
    ),

    // Whether a note is out of this actor's reach, or one that nixie never had.
    readIsHidden: kit.readPort(async (tx, actor: Pick<Actor, 'id'>, subject: SubjectRef) => {
      if (subject.type !== NOTE_SUBJECT_TYPE) {
        return false;
      }

      const asker = await readAsker(tx, parts, actor);
      const row = await readNoteRow(tx, subject.id, asker);

      return row === null;
    }),

    // A whole note for a program that takes one as its input.
    readText: kit.readPort((tx, action: ActionOrigin, noteID: string) =>
      readNoteText(tx, parts, action, noteID),
    ),
  };
}

export type NotebookFeature = ReturnType<typeof notebook>['feature'];
