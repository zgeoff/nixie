import {
  ActionMenu,
  Badge,
  ConfirmDialog,
  CopyValue,
  Loading,
  Row,
  TextAction,
} from '@heynixie/design-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ScreenDrawing } from './screen-drawing.tsx';
import type { ListedScreen, ListedWidget } from './types.ts';

export interface ScreenRowProps {
  readonly widgets: readonly ListedWidget[];
  readonly screen: ListedScreen;

  // whether it is the screen of this browser, or null while nobody knows yet
  readonly isOwn: boolean | null;

  readonly shownID: string | null;
}

// One screen by its name, and the way to take it away.
export function ScreenRow(props: ScreenRowProps): ReactNode {
  const screen = props.screen;
  const shownID = props.shownID;
  const [removal, setRemoval] = useState<ListedScreen | null>(null);
  const [isIDOpen, setIDOpen] = useState(false);
  const label = shownID === null ? screen.name : `${screen.name} (${screen.screenID})`;

  return (
    <Row
      end={
        props.isOwn === false ? (
          <>
            <ActionMenu
              label={`Actions for ${label}`}
              items={[
                {
                  label: 'Remove',
                  onSelect: () => {
                    setRemoval(screen);
                  },
                },
              ]}
            />
            {removal !== null && removal.sessionID === screen.sessionID ? (
              <ScreenRemoval
                label={label}
                onKeep={() => {
                  setRemoval(null);
                }}
                screen={screen}
              />
            ) : null}
          </>
        ) : null
      }
      facts={
        <>
          <p>
            {screen.kind === 'screen' ? 'Screen' : 'Browser'}{' '}
            {shownID === screen.screenID ? `(${shownID}) ` : null}
            {shownID === null || shownID === screen.screenID ? null : (
              <>
                <TextAction
                  aria-expanded={isIDOpen}
                  aria-label={`${isIDOpen ? 'Hide' : 'Show'} full ID for ${screen.name} (${shownID})`}
                  onClick={() => {
                    setIDOpen(!isIDOpen);
                  }}
                  size="note"
                >
                  ({shownID})
                </TextAction>{' '}
              </>
            )}
            · {formatConnection(screen)}
            {screen.size === null
              ? null
              : ` · ${screen.size.width}\u{A0}×\u{A0}${screen.size.height}`}
          </p>
          {screen.isSignedIn && screen.isOnline ? (
            <p>{formatShowing(screen, props.widgets)}</p>
          ) : null}
        </>
      }
      lead={<ScreenDrawing screen={screen} />}
      mark={props.isOwn === true ? <Badge tone="plain">This browser</Badge> : null}
      title={screen.name}
      titleLevel={3}
    >
      {isIDOpen ? <CopyValue label="Screen ID" value={screen.screenID} /> : null}
    </Row>
  );
}

interface ScreenRemovalProps {
  readonly screen: ListedScreen;
  readonly label: string;
  readonly onKeep: () => void;
}

// Signs the screen out, which takes it off the list, or takes one off that is signed out already. It
// waits for the saved layouts, so you see what goes before you press.
function ScreenRemoval(props: ScreenRemovalProps): ReactNode {
  const screen = props.screen;
  const nixie = useNixieClient();
  const revoke = usePress('devices.revoke', screen);
  const remove = usePress('screens.remove', screen);
  const press = screen.sessionID === null ? remove : revoke;

  const layouts = useQuery(
    buildOperationQuery(nixie, 'screens.list-layouts', { screenID: screen.screenID }),
  );

  const ready = layouts.isSuccess && layouts.fetchStatus === 'idle';
  const client = useQueryClient();

  const removal = useMutation({
    onSuccess: () => {
      props.onKeep();
      void client.invalidateQueries({ queryKey: buildOperationKey('screens.list') });
    },
    mutationFn: async () => {
      await (screen.sessionID === null
        ? runOperation(remove, { screenID: screen.screenID })
        : runOperation(revoke, { sessionID: screen.sessionID }));
    },
  });

  return (
    <ConfirmDialog
      cancelLabel="Keep it"
      confirmLabel="Remove it"
      heading={`Remove ${props.label}?`}
      isDisabled={removal.isPending || !ready}
      isPending={removal.isPending && press.openSheet === null}
      onCancel={props.onKeep}
      onConfirm={() => {
        removal.mutate();
      }}
      status={
        <>
          <PressWait press={press} />
          <PressError error={removal.error}>{`${props.label} is still there.`}</PressError>
        </>
      }
    >
      {screen.isSignedIn || ready ? (
        <p>
          {screen.isSignedIn ? `This signs ${props.label} out. ` : null}
          {ready ? formatLayouts(layouts.data.map((layout) => layout.name)) : null}
        </p>
      ) : null}
      {layouts.isPaused ? (
        <Loading>Waiting for a connection to check saved layouts…</Loading>
      ) : null}
      {layouts.isFetching ? <Loading>Checking saved layouts…</Loading> : null}
      <ReadProblem read={layouts}>The saved layouts did not load.</ReadProblem>
    </ConfirmDialog>
  );
}

function formatLayouts(names: readonly string[]): string {
  return names.length === 0
    ? 'It has no saved layout.'
    : `Its saved layouts go for good: ${names.join(', ')}.`;
}

function formatConnection(screen: ListedScreen): ReactNode {
  if (!screen.isSignedIn) {
    return 'Signed out';
  }

  if (screen.isOnline) {
    return 'Online';
  }

  return screen.offlineSince === null ? (
    'Offline'
  ) : (
    <>
      Offline since <ShownTime atMs={screen.offlineSince} />
    </>
  );
}

function formatShowing(screen: ListedScreen, widgets: readonly ListedWidget[]): ReactNode {
  if (!screen.isOn) {
    return 'Screen off';
  }

  return match(screen.showing)
    .with(null, () => 'Blank')
    .with({ kind: 'idle' }, () => 'Idle')
    .with({ kind: 'show' }, (show) => {
      const shown = show.fileID === null ? 'Text' : 'Picture';

      return show.until === null ? (
        shown
      ) : (
        <>
          {shown} until <ShownTime atMs={show.until} />
        </>
      );
    })
    .with({ kind: 'layout' }, () => {
      const placements = widgets.flatMap((widget) =>
        widget.instances.flatMap((instance) =>
          instance.placements
            .filter((place) => place.screenID === screen.screenID && place.layout === null)
            .map((place) => ({ region: place.region, name: instance.name })),
        ),
      );

      const regions = new Set(placements.map((place) => place.region));

      return regions.size === 0 || regions.size !== placements.length
        ? 'Layout'
        : placements.map((place) => `${place.name} (${place.region})`).join(', ');
    })
    .exhaustive();
}
