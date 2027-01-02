import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { NOTEBOOK_READS, NOTE_SUBJECT_TYPE } from './constants.ts';
import { nameNoteSubject } from './name-note-subject.ts';
import { NotePage } from './note-page.tsx';
import { NotebookCheckPage } from './notebook-check-page.tsx';
import { NotebookPage } from './notebook-page.tsx';
import { readNoteSearch, readNotebookSearch } from './read-notebook-search.ts';
import type { LinkedRecord } from './types.ts';

export interface NotebookModuleOptions {
  // the records of other features that a note can link to
  readonly linkedRecords: readonly LinkedRecord[];
}

export function buildNotebookModule(options: NotebookModuleOptions): WebModule<'notebook'> {
  return {
    name: 'notebook',
    nav: [{ label: 'Notebook', to: '/notebook' }],
    needs: ['notebook.list', 'notebook.find', 'notebook.read'],
    routes: (root) => buildNotebookRoutes(root, options.linkedRecords),
    watches: [
      { eventKindPrefix: 'notebook.', operations: NOTEBOOK_READS },

      // a forget writes no notebook event, and what links to a forgotten record reads as gone
      {
        eventKindPrefix: 'events.erased',
        subjectPrefixes: [NOTE_SUBJECT_TYPE],
        operations: NOTEBOOK_READS,
      },
      {
        eventKindPrefix: 'events.erased',
        subjectPrefixes: [
          'threads.message',
          'kernel.action',
          ...options.linkedRecords.map((link) => link.type),
        ],
        operations: ['notebook.read', 'notebook.list-broken-links'],
      },
    ],
    subjects: { types: [NOTE_SUBJECT_TYPE], name: nameNoteSubject },
    erasingOperations: ['notebook.forget'],
  };
}

function buildNotebookRoutes(
  root: AnyRoute,
  linkedRecords: readonly LinkedRecord[],
): readonly AnyRoute[] {
  return [
    createRoute({
      getParentRoute: () => root,
      path: '/notebook',
      validateSearch: readNotebookSearch,
      component: NotebookRoute,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/notebook/check',
      component: () => <NotebookCheckPage linkedRecords={linkedRecords} />,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/notebook/$noteID',
      validateSearch: readNoteSearch,
      component: () => <NoteRoute linkedRecords={linkedRecords} />,
    }),
  ];
}

function NotebookRoute(): ReactNode {
  const navigate = useNavigate();
  const draft = useRef<string | null>(null);
  const search = readNotebookSearch(useSearch({ strict: false }));

  return (
    <NotebookPage
      onSearch={(next, isTyping) => {
        const current = JSON.stringify(search);
        const target = JSON.stringify(next);
        const replace = draft.current === current;

        if (target === current && isTyping === true) {
          return;
        }

        draft.current = isTyping === true ? target : null;
        void navigate({ to: '/notebook', search: next, replace });
      }}
      search={search}
    />
  );
}

interface LinkedRecordsProps {
  readonly linkedRecords: readonly LinkedRecord[];
}

function NoteRoute(props: LinkedRecordsProps): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const noteID = params['noteID'];
  const search = readNoteSearch(useSearch({ strict: false }));

  invariant(noteID !== undefined, 'the note route names a note');

  return (
    <NotePage key={noteID} linkedRecords={props.linkedRecords} noteID={noteID} search={search} />
  );
}
