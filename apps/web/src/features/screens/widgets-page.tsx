import {
  Empty,
  List,
  Loading,
  Page,
  PageHeader,
  SearchField,
  SearchToolbar,
} from '@heynixie/design-system';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { useDisplayLists } from './use-display-lists.ts';
import { WidgetRow } from './widget-row.tsx';

export function WidgetsPage(): ReactNode {
  const displays = useDisplayLists();
  const listed = displays.listed;
  const widgets = displays.widgets;
  const [words, setWords] = useState('');
  const query = words.trim().toLowerCase();

  const matches = widgets.data?.filter(
    (widget) =>
      widget.name.toLowerCase().includes(query) ||
      widget.instances.some((instance) => instance.name.toLowerCase().includes(query)),
  );

  return (
    <Page>
      <PageHeader
        actions={<PressLink kind="plain" label="All screens" size="medium" to="/screens" />}
        title="Widgets"
      />
      {(widgets.data?.length ?? 0) > 0 || words !== '' ? (
        <SearchToolbar
          isSticky
          search={<SearchField label="Search widgets" words={words} onSearch={setWords} />}
        />
      ) : null}
      {widgets.isPending ? <Loading>Loading widgets…</Loading> : null}
      <ReadProblem read={listed}>The names of your screens did not load.</ReadProblem>
      <ReadProblem read={widgets}>
        {widgets.data === undefined
          ? 'The widgets did not load.'
          : 'The widgets did not refresh, so this is the last list.'}
      </ReadProblem>
      {matches?.length === 0 && !widgets.isError ? (
        <Empty isSearch={query !== ''}>
          {query === ''
            ? 'Ask nixie to make a widget for one of your screens.'
            : 'No matching widgets. Try another widget or instance name.'}
        </Empty>
      ) : null}
      <List aria-label="Widgets">
        {(matches ?? []).map((widget) => (
          <WidgetRow key={widget.widgetID} widget={widget} screens={listed.data ?? []} />
        ))}
      </List>
    </Page>
  );
}
