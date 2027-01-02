import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddScreen } from './add-screen.tsx';
import { ScreenRow } from './screen-row.tsx';
import type { ListedScreen } from './types.ts';
import { WidgetRow } from './widget-row.tsx';

// Every screen by its name, the code that signs another one in, and every widget down to its files.
export function ScreensPage(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'screens.list', {}));

  const current = useQuery({
    queryKey: ['session', 'current'],
    queryFn: () => nixie.client.session.current({}),
  });

  const widgets = useQuery(
    buildOperationQuery(nixie, 'screens.list-widgets', { includeRetired: true }),
  );

  const refreshScreens = listed.refetch;
  const refreshWidgets = widgets.refetch;

  const refresh = useCallback(() => {
    void refreshScreens();
    void refreshWidgets();
  }, [refreshScreens, refreshWidgets]);

  useEffect(() => {
    const nowMs = nixie.now();
    let nextMs = Infinity;

    for (const screen of listed.data ?? []) {
      const untilMs = screen.showing?.kind === 'show' ? screen.showing.until : null;

      if (untilMs !== null && untilMs > nowMs) {
        nextMs = Math.min(nextMs, untilMs);
      }

      for (const region of screen.layout?.regions ?? []) {
        if (region.until !== null && region.until > nowMs) {
          nextMs = Math.min(nextMs, region.until);
        }
      }
    }

    if (nextMs === Infinity) {
      return () => {};
    }

    let unsubscribe = () => {};

    const stop = nixie.startTimer(() => {
      if (nixie.page.isShown()) {
        refresh();
      } else {
        unsubscribe = nixie.page.subscribe((shown) => {
          if (shown) {
            unsubscribe();
            refresh();
          }
        });
      }
    }, nextMs - nowMs);

    return () => {
      stop();
      unsubscribe();
    };
  }, [listed.data, listed.dataUpdatedAt, nixie, refresh]);

  const sessionID = current.data?.sessionID;

  const screens = (listed.data ?? []).toSorted(
    (first, second) =>
      Number(second.sessionID === sessionID) - Number(first.sessionID === sessionID),
  );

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
        <h1 className={pageStyles.heading}>Screens</h1>
        <div className={pageStyles.actions}>
          <Link className={pageStyles.sectionLink} to="/my-screen">
            Open my screen
          </Link>
          <Link className={pageStyles.sectionLink} to="/screen">
            Full window
          </Link>
        </div>
      </header>
      <AddScreen />
      <ListHeading title="Your displays" detail={listed.data?.length}>
        <TextAction
          size="detail"
          aria-label="Refresh screens"
          disabled={listed.isFetching || widgets.isFetching}
          onClick={refresh}
        >
          Refresh
        </TextAction>
      </ListHeading>
      {current.isError ? (
        <p role="alert">
          Couldn’t identify this browser. {describeRequestError(current.error)}{' '}
          <button
            type="button"
            className={pageStyles.button}
            onClick={() => {
              void current.refetch();
            }}
          >
            Retry identification
          </button>
        </p>
      ) : null}
      {listed.data?.length === 0 && !listed.isError ? (
        <p className={pageStyles.muted}>
          No screens yet. Sign in on another browser or use a code to add a wall screen.
        </p>
      ) : null}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the screens…</p> : null}
      {listed.isError ? (
        <p role="alert">
          {listed.data === undefined
            ? 'The screens did not load.'
            : 'Couldn’t refresh screens. You’re seeing the last list.'}{' '}
          {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      <ul aria-label="Screens" className={pageStyles.list}>
        {screens.map((screen) => (
          <ScreenRow
            shownID={pickShownID(screen, screens)}
            isOwn={sessionID === undefined ? null : screen.sessionID === sessionID}
            key={screen.screenID}
            screen={screen}
            widgets={widgets.data ?? []}
          />
        ))}
      </ul>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '3',
          marginTop: '3',
        })}
      >
        <ListHeading title="Widgets" detail={matches?.length} />
        {(widgets.data?.length ?? 0) > 0 || words !== '' ? (
          <div className={css({ width: 'full', maxWidth: '21rem' })}>
            <SearchField label="Search widgets" words={words} onSearch={setWords} />
          </div>
        ) : null}
      </div>
      {widgets.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading widgets…
        </p>
      ) : null}
      {widgets.isError ? (
        <p role="alert">
          {widgets.data === undefined
            ? 'The widgets did not load.'
            : 'Couldn’t refresh widgets. You’re seeing the last list.'}{' '}
          {describeRequestError(widgets.error)}{' '}
          <button
            type="button"
            className={pageStyles.button}
            onClick={() => {
              void widgets.refetch();
            }}
          >
            Retry widgets
          </button>
        </p>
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
          <WidgetRow key={widget.widgetID} screens={screens} widget={widget} />
        ))}
      </ul>
    </main>
  );
}

const SHOWN_ID_LENGTH = 8;

function pickShownID(screen: ListedScreen, screens: readonly ListedScreen[]): string | null {
  const twins = screens.filter(
    (other) => other.screenID !== screen.screenID && other.name === screen.name,
  );

  if (twins.length === 0) {
    return null;
  }

  const prefix = screen.screenID.slice(0, SHOWN_ID_LENGTH);

  return twins.some((other) => other.screenID.slice(0, SHOWN_ID_LENGTH) === prefix)
    ? screen.screenID
    : prefix;
}
