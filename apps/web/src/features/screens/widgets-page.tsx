import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
    <main className={pageStyles.page}>
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Widgets</h1>
        <Link to="/screens" className={pageStyles.sectionLink}>
          Screens
        </Link>
      </header>
      {(widgets.data?.length ?? 0) > 0 || words !== '' ? (
        <SearchField label="Search widgets" words={words} onSearch={setWords} />
      ) : null}
      {widgets.isPending ? <p role="status">Loading widgets…</p> : null}
      {listed.isError ? (
        <p role="alert">Couldn’t load display names. {describeRequestError(listed.error)}</p>
      ) : null}
      {widgets.isError ? (
        <p role="alert">
          {widgets.data === undefined
            ? 'The widgets did not load.'
            : 'Couldn’t refresh widgets. You’re seeing the last list.'}{' '}
          {describeRequestError(widgets.error)}
        </p>
      ) : null}
      {widgets.isError || listed.isError ? (
        <div>
          <Pressable
            kind="plain"
            size="small"
            label="Retry widgets"
            disabled={widgets.isFetching || listed.isFetching}
            onClick={displays.refresh}
          />
        </div>
      ) : null}
      {matches?.length === 0 && !widgets.isError ? (
        <p role="status" className={pageStyles.muted}>
          {query === ''
            ? 'Ask nixie to make a widget for one of your screens.'
            : 'No matching widgets. Try another widget or instance name.'}
        </p>
      ) : null}
      <ul aria-label="Widgets" className={pageStyles.list}>
        {(matches ?? []).map((widget) => (
          <WidgetRow key={widget.widgetID} widget={widget} screens={listed.data ?? []} />
        ))}
      </ul>
    </main>
  );
}
