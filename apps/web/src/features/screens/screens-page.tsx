import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddScreen } from './add-screen.tsx';
import { ScreenRow } from './screen-row.tsx';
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
          The screens did not load. {describeRequestError(listed.error)}{' '}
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
            isOwn={current.data === undefined ? null : screen.sessionID === current.data.sessionID}
            key={screen.screenID}
            screen={screen}
          />
        ))}
      </ul>
      <AddScreen />
      <ListHeading title="Widgets" detail={widgets.data?.length} />
      {widgets.isError ? (
        <p role="alert">The widgets did not load. {describeRequestError(widgets.error)}</p>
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
