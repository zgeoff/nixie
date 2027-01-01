import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, redirect, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { FILE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { describeFileOrigin } from './describe-file-origin.ts';
import { FilesPage } from './files-page.tsx';
import { nameFileSubject } from './name-file-subject.ts';
import { readFilesSearch } from './read-files-search.ts';
import { RecentFiles } from './recent-files.tsx';
import { SentFile } from './sent-file.tsx';

// Files that messages carry, and the page that lists every file.
export const filesModule: WebModule<'files'> = {
  name: 'files',
  Glance: RecentFiles,
  nav: [{ label: 'Files', to: '/files' }],
  needs: ['files.open', 'files.list'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/files',
      validateSearch: readFilesSearch,

      // the router keeps a filter that the page doesn't know, so this takes it out of the address
      beforeLoad: (options) => {
        const search: Record<string, unknown> = options.location.search;

        if (search['kind'] !== readFilesSearch(search).kind) {
          redirect({ to: '/files', search: {}, replace: true, throw: true });
        }
      },
      component: FilesRoute,
    }),
  ],
  watches: [
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: [FILE_SUBJECT_TYPE],
      operations: ['files.list', 'files.open'],
    },

    // The list holds saved files alone, so a file on its way in or out changes nothing on it. After a
    // forget, nixie removes the bytes of each file by itself, long after the erases took it off the list.
    { eventKindPrefix: 'files.saved', operations: ['files.list'] },
    { eventKindPrefix: 'files.opened', operations: ['files.list'] },
  ],
  subjects: { types: [FILE_SUBJECT_TYPE], name: nameFileSubject },
  describeFile: describeFileOrigin,
  FileView: SentFile,
};

function FilesRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readFilesSearch(useSearch({ strict: false }));

  return (
    <FilesPage
      kind={search.kind}
      onKind={(kind) => {
        void navigate({ to: '/files', search: kind === undefined ? {} : { kind } });
      }}
    />
  );
}
