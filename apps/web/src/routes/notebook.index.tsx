import { createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { NotebookList } from '../components/notebook-list';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession } from '../conversation/read-route-session';
import { makePrivateSearch } from '../notebook/make-private-search';
import { makeQuerySearch } from '../notebook/make-query-search';
import { makeRetiredSearch } from '../notebook/make-retired-search';
import type { NotebookSearch } from '../notebook/parse-notebook-search';
import { parseNotebookSearch } from '../notebook/parse-notebook-search';

export const Route = createFileRoute('/notebook/')({
  component: Notebook,
  validateSearch: (search: Record<string, unknown>): NotebookSearch => parseNotebookSearch(search),
  loader: (options) => readRouteSession(options.context),
});

function Notebook(): ReactNode {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <NotebookList
        onSearch={(query, tags) => {
          void navigate({ search: makeQuerySearch(query, tags) });
        }}
        onShowPrivateChange={(showPrivate) => {
          void navigate({ search: makePrivateSearch(showPrivate) });
        }}
        onShowRetiredChange={(showRetired) => {
          void navigate({ search: makeRetiredSearch(showRetired) });
        }}
        query={search.query ?? ''}
        showPrivate={search.private === 1}
        showRetired={search.retired === 1}
        tags={search.tags ?? ''}
      />
    </SignedInPage>
  );
}
