import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { FILE_SUBJECT_TYPE } from './constants.ts';
import { describeFileForget } from './describe-file-forget.ts';
import { describeFileOrigin } from './describe-file-origin.ts';
import { FilesPage } from './files-page.tsx';
import { nameFileSubject } from './name-file-subject.ts';
import { readFilesSearch } from './read-files-search.ts';
import { SentFile } from './sent-file.tsx';

// Files that messages carry, and the page that lists every file. A forget can erase a file while a
// message still holds it, so each erase reads the files again.
export const filesModule: WebModule = {
  name: 'files',
  nav: [{ label: 'Files', to: '/files' }],
  needs: ['files.open', 'files.list'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/files',
      validateSearch: readFilesSearch,
      component: FilesRoute,
    }),
  ],
  watches: [
    { eventKindPrefix: 'events.erased', operations: ['files.open', 'files.list'] },
    { eventKindPrefix: 'files.', operations: ['files.list'] },

    // a page of the list says which files were sent to you
    { eventKindPrefix: 'code.file-sent', operations: ['files.list'] },
  ],
  subjects: { types: [FILE_SUBJECT_TYPE], name: nameFileSubject },
  describeForget: describeFileForget,
  describeFile: describeFileOrigin,
  erasingOperations: ['code.forget'],
  programOperations: ['code.run'],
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
