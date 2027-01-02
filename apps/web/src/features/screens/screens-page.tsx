import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddScreen } from './add-screen.tsx';
import { ScreenRow } from './screen-row.tsx';
import type { ListedScreen } from './types.ts';
import { useDisplayLists } from './use-display-lists.ts';

export function ScreensPage(): ReactNode {
  const displays = useDisplayLists();
  const listed = displays.listed;
  const widgets = displays.widgets;
  const nixie = useNixieClient();

  const current = useQuery({
    queryKey: ['session', 'current'],
    queryFn: () => nixie.client.session.current({}),
  });

  const sessionID = current.data?.sessionID;

  const screens = (listed.data ?? []).toSorted(
    (first, second) =>
      Number(second.sessionID === sessionID) - Number(first.sessionID === sessionID),
  );

  return (
    <main className={pageStyles.page}>
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Screens</h1>
        <div className={pageStyles.actions}>
          <Link className={pageStyles.sectionLink} to="/my-screen">
            Open this browser’s screen
          </Link>
          <Link className={pageStyles.sectionLink} to="/widgets">
            Widgets
          </Link>
        </div>
      </header>
      <AddScreen />
      <ListHeading title="Your displays" detail={listed.data?.length}>
        <TextAction
          size="detail"
          aria-label="Refresh screens"
          disabled={listed.isFetching || widgets.isFetching}
          onClick={displays.refresh}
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
      {widgets.isError ? (
        <p role="alert">
          Couldn’t refresh widget placements. {describeRequestError(widgets.error)}
        </p>
      ) : null}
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
