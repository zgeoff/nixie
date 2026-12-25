import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { describeNoteLinks } from './describe-note-links.ts';
import { NotePage } from './note-page.tsx';
import { NotebookPage } from './notebook-page.tsx';
import { readNotebookSearch } from './read-notebook-search.ts';

export const notebookModule: WebModule<'notebook'> = {
  name: 'notebook',
  nav: [{ label: 'Notebook', to: '/notebook' }],
  needs: ['notebook.list', 'notebook.find', 'notebook.read'],
  routes: buildNotebookRoutes,
  watches: [
    {
      eventKindPrefix: 'notebook.',
      operations: ['notebook.list', 'notebook.find', 'notebook.read', 'notebook.versions'],
    },
  ],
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
    createRoute({ getParentRoute: () => root, path: '/notebook/$noteID', component: NoteRoute }),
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

function NoteRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const noteID = params['noteID'];

  invariant(noteID !== undefined, 'the note route names a note');

  return <NotePage key={noteID} noteID={noteID} />;
}
