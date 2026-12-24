import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { NOTEBOOK_READS, NOTE_SUBJECT_TYPE } from './constants.ts';
import { describeNoteLinks } from './describe-note-links.ts';
import { nameNoteSubject } from './name-note-subject.ts';
import { NotePage } from './note-page.tsx';
import { NotebookCheckPage } from './notebook-check-page.tsx';
import { NotebookPage } from './notebook-page.tsx';
import { readNoteSearch, readNotebookSearch, readPrivateSearch } from './read-notebook-search.ts';

export const notebookModule: WebModule = {
  name: 'notebook',
  nav: [{ label: 'Notebook', to: '/notebook' }],
  needs: ['notebook.list', 'notebook.find', 'notebook.read'],
  routes: buildNotebookRoutes,
  watches: [
    { eventKindPrefix: 'notebook.', operations: NOTEBOOK_READS },

    // a link reads as gone once what it points at is forgotten
    {
      eventKindPrefix: 'events.erased',
      operations: ['notebook.read', 'notebook.list-broken-links'],
    },
  ],
  subjects: { types: [NOTE_SUBJECT_TYPE], name: nameNoteSubject },
  forgets: (subject) => ({ operation: 'notebook.forget', input: { noteID: subject.id } }),
  describeForget: describeNoteLinks,
  erasingOperations: ['notebook.forget'],
};

function buildNotebookRoutes(root: AnyRoute): readonly AnyRoute[] {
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
      validateSearch: readPrivateSearch,
      component: NotebookCheckRoute,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/notebook/$noteID',
      validateSearch: readNoteSearch,
      component: NoteRoute,
    }),
  ];
}

function NotebookRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readNotebookSearch(useSearch({ strict: false }));

  return (
    <NotebookPage
      key={JSON.stringify(search)}
      onSearch={(next) => {
        void navigate({ to: '/notebook', search: next });
      }}
      search={search}
    />
  );
}

function NotebookCheckRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readPrivateSearch(useSearch({ strict: false }));

  return (
    <NotebookCheckPage
      isPrivateShown={search.private === true}
      onShowPrivateChange={(isPrivateShown) => {
        void navigate({ to: '/notebook/check', search: isPrivateShown ? { private: true } : {} });
      }}
    />
  );
}

function NoteRoute(): ReactNode {
  const navigate = useNavigate();
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const noteID = params['noteID'];
  const search = readNoteSearch(useSearch({ strict: false }));

  invariant(noteID !== undefined, 'the note route names a note');

  return (
    <NotePage
      key={noteID}
      noteID={noteID}
      onShowPrivate={() => {
        void navigate({
          to: '/notebook/$noteID',
          params: { noteID },
          search: { ...search, private: true },
        });
      }}
      search={search}
    />
  );
}
