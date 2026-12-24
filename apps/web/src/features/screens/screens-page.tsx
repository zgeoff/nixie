import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddScreen } from './add-screen.tsx';
import { ScreenRow } from './screen-row.tsx';
import { useScreenFeed } from './use-screen-feed.ts';
import { WidgetRow } from './widget-row.tsx';

// Every screen with what it shows, the code that signs another one in, and every widget down to its
// files.
export function ScreensPage(): ReactNode {
  const nixie = useNixieClient();
  const own = useScreenFeed().state.scene?.screenID ?? null;
  const listed = useQuery(buildOperationQuery(nixie, 'screens.list', {}));

  const widgets = useQuery(
    buildOperationQuery(nixie, 'screens.list-widgets', { includeRetired: true }),
  );

  const screens = listed.data ?? [];

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Screens</h1>
      <p className={pageStyles.muted}>
        The assistant can put something on each screen. Every browser you are signed in to is one
        too, and shows it on its Screen page.
      </p>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the screens…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The screens did not load. {describeCallError(listed.error)}{' '}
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
            hasTwin={screens.some((other) => other !== screen && other.name === screen.name)}
            isOwn={screen.screenID === own}
            key={screen.screenID}
            screen={screen}
            widgets={widgets.data ?? []}
          />
        ))}
      </ul>
      <AddScreen />
      <h2 className={pageStyles.subheading}>Widgets</h2>
      {widgets.isError ? (
        <p role="alert">The widgets did not load. {describeCallError(widgets.error)}</p>
      ) : null}
      {widgets.data?.length === 0 ? (
        <p className={pageStyles.muted}>The assistant has written no widget yet.</p>
      ) : null}
      <ul aria-label="Widgets" className={pageStyles.list}>
        {(widgets.data ?? []).map((widget) => (
          <WidgetRow key={widget.widgetID} screens={screens} widget={widget} />
        ))}
      </ul>
    </main>
  );
}
