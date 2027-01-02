import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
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
  const [removal, setRemoval] = useState<ListedScreen | null>(null);
  const label = props.shownID === null ? screen.name : `${screen.name} (${screen.screenID})`;
  const kind = screen.kind === 'screen' ? 'Screen' : 'Browser';

  return (
    <li
      className={css({
        display: 'grid',
        gridTemplateColumns: {
          base: 'auto minmax(0,1fr) auto',
          lg: 'auto minmax(0,1fr) minmax(0,1.1fr) 6rem',
        },
        columnGap: { base: '2', md: '4' },
        rowGap: '1',
        paddingBlock: '4',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
        alignItems: 'center',
      })}
    >
      <strong
        className={css({
          textStyle: 'panelTitle',
          gridColumn: '2',
          gridRow: '1',
          alignSelf: 'end',
        })}
      >
        {screen.name}
      </strong>
      <span
        className={css({
          gridColumn: '2',
          gridRow: '2',
          textStyle: 'note',
          color: 'text.muted',
          overflowWrap: 'anywhere',
          alignSelf: 'start',
        })}
      >
        <span>{props.isOwn === true ? 'This browser' : kind}</span>
        {props.shownID === null ? null : (
          <>
            {' '}
            {props.shownID === screen.screenID ? (
              `(${screen.screenID})`
            ) : (
              <ScreenID prefix={props.shownID} screen={screen} />
            )}
          </>
        )}
      </span>
      <div className={css({ gridColumn: '1', gridRow: '1 / 3' })}>
        <ScreenDrawing screen={screen} />
      </div>
      <div
        className={css({
          gridColumn: { base: '1 / -1', lg: '3' },
          gridRow: { base: '3', lg: '1 / 3' },
          display: 'grid',
          gap: '1',
          textStyle: 'note',
        })}
      >
        <span className={css({ color: 'text.muted' })}>
          {formatConnection(screen)}
          {screen.size === null ? null : (
            <>
              {' '}
              {screen.size.width} × {screen.size.height}
            </>
          )}
        </span>
        {screen.isSignedIn && screen.isOnline ? formatShowing(screen, props.widgets) : null}
      </div>
      {props.isOwn === false ? (
        <div className={css({ gridColumn: '-2', gridRow: '1 / 3', justifySelf: 'end' })}>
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
        </div>
      ) : null}
      {removal !== null && props.isOwn === false && removal.sessionID === screen.sessionID ? (
        <ScreenRemoval
          label={label}
          onKeep={() => {
            setRemoval(null);
          }}
          screen={screen}
        />
      ) : null}
    </li>
  );
}

interface ScreenIDProps {
  readonly prefix: string;
  readonly screen: ListedScreen;
}

function ScreenID(props: ScreenIDProps): ReactNode {
  const [expanded, setExpanded] = useState(false);
  const label = `${props.screen.name} (${props.prefix})`;

  return (
    <>
      <TextAction
        aria-expanded={expanded}
        aria-label={`${expanded ? 'Hide' : 'Show'} full ID for ${label}`}
        onClick={() => {
          setExpanded(!expanded);
        }}
        size="note"
      >
        ({props.prefix})
      </TextAction>
      {expanded ? (
        <code className={css({ display: 'block', marginTop: '3', userSelect: 'all' })}>
          {props.screen.screenID}
        </code>
      ) : null}
    </>
  );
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
    return <strong>Screen off</strong>;
  }

  return match(screen.showing)
    .with(null, () => <strong>Blank</strong>)
    .with({ kind: 'idle' }, () => <strong>Idle</strong>)
    .with({ kind: 'show' }, (show) => (
      <span>
        <strong>{show.fileID === null ? 'Text' : 'Picture'}</strong>
        {show.until === null ? null : (
          <>
            {' '}
            until <ShownTime atMs={show.until} />
          </>
        )}
      </span>
    ))
    .with({ kind: 'layout' }, () => {
      const placements = widgets.flatMap((widget) =>
        widget.instances.flatMap((instance) =>
          instance.placements
            .filter((place) => place.screenID === screen.screenID && place.layout === null)
            .map((place) => ({ region: place.region, name: instance.name })),
        ),
      );

      const regions = new Set(placements.map((place) => place.region));

      if (regions.size === 0 || regions.size !== placements.length) {
        return <strong>Layout</strong>;
      }

      return (
        <strong>{placements.map((place) => `${place.name} (${place.region})`).join(', ')}</strong>
      );
    })
    .exhaustive();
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
    <ConfirmationDialog
      heading={`Remove ${props.label}?`}
      onDismiss={removal.isPending ? null : props.onKeep}
    >
      <span>
        {screen.isSignedIn ? `This signs ${props.label} out. ` : null}
        {ready ? formatLayouts(layouts.data.map((layout) => layout.name)) : null}
      </span>
      {layouts.isPaused ? (
        <p role="status">Waiting for a connection to check saved layouts…</p>
      ) : null}
      {layouts.isFetching ? <p role="status">Checking saved layouts…</p> : null}
      {layouts.isError && layouts.fetchStatus === 'idle' ? (
        <p role="alert">
          The saved layouts did not load. {describeRequestError(layouts.error)}{' '}
          <Pressable
            label="Retry layouts"
            size="small"
            kind="plain"
            onClick={() => {
              void layouts.refetch();
            }}
          />
        </p>
      ) : null}
      <ConfirmButtons
        disabled={removal.isPending || !ready}
        pending={removal.isPending}
        onConfirm={() => {
          removal.mutate();
        }}
        onCancel={props.onKeep}
        confirmLabel="Remove it"
        cancelLabel="Keep it"
      />
      <PressWait press={screen.sessionID === null ? remove : revoke} />
      {removal.isError ? (
        <p role="alert">{describePressError(`${props.label} is still there.`, removal.error)}</p>
      ) : null}
    </ConfirmationDialog>
  );
}

function formatLayouts(names: readonly string[]): string {
  return names.length === 0
    ? 'It has no saved layout.'
    : `Its saved layouts go for good: ${names.join(', ')}.`;
}
