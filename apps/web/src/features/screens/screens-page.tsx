import {
  Empty,
  List,
  Loading,
  Page,
  PageHeader,
  Section,
  TextAction,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { PressLink } from '../../system/links/press-link.ts';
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
    <Page>
      <PageHeader
        actions={
          <>
            <AddScreen />
            <PressLink kind="plain" label="This browser's screen" size="medium" to="/my-screen" />
            <PressLink kind="plain" label="Widgets" size="medium" to="/widgets" />
          </>
        }
        title="All screens"
      />
      <Section
        title="Your displays"
        detail={listed.data?.length}
        actions={
          <TextAction
            size="detail"
            aria-label="Refresh screens"
            disabled={listed.isFetching || widgets.isFetching}
            onClick={displays.refresh}
          >
            Refresh
          </TextAction>
        }
      >
        <ReadProblem read={current}>
          nixie couldn’t tell which screen is this browser’s.
        </ReadProblem>
        <ReadProblem read={listed}>
          {listed.data === undefined
            ? 'The screens did not load.'
            : 'The screens did not refresh, so this is the last list.'}
        </ReadProblem>
        <ReadProblem read={widgets}>
          What each screen shows may be out of date, because the widgets did not load.
        </ReadProblem>
        {listed.isPending ? <Loading>Loading the screens…</Loading> : null}
        {listed.data?.length === 0 && !listed.isError ? (
          <Empty title="No screens yet">
            Sign in on another browser, or add a wall screen with a code.
          </Empty>
        ) : null}
        <List aria-label="Screens">
          {screens.map((screen) => (
            <ScreenRow
              shownID={pickShownID(screen, screens)}
              isOwn={sessionID === undefined ? null : screen.sessionID === sessionID}
              key={screen.screenID}
              screen={screen}
              widgets={widgets.data ?? []}
            />
          ))}
        </List>
      </Section>
    </Page>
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
