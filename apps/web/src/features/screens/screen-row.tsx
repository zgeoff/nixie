import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ListedScreen } from './types.ts';

export interface ScreenRowProps {
  readonly screen: ListedScreen;

  // whether it is the screen of this browser, or null while nobody knows yet
  readonly isOwn: boolean | null;

  // whether another screen has the same name
  readonly hasTwin: boolean;
}

// One screen by its name, and the way to take it away.
export function ScreenRow(props: ScreenRowProps): ReactNode {
  const screen = props.screen;
  const [isRemoving, setRemoving] = useState(false);
  const label = props.hasTwin ? `${screen.name} (${screen.screenID})` : screen.name;
  const kind = screen.kind === 'screen' ? 'Screen' : 'Browser';

  return (
    <li
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr) auto',
        columnGap: '3',
        rowGap: '1',
        paddingBlock: '4',
        borderBottomWidth: '1px',
        alignItems: 'center',
        '& > :is([role=group],p)': { gridColumn: '1 / -1' },
      })}
    >
      <strong
        className={css({
          textStyle: 'panelTitle',
          display: 'flex',
          alignItems: 'center',
          gap: '3',
          minWidth: '0',
        })}
      >
        {label}
      </strong>
      <span className={css({ gridColumn: '1', textStyle: 'note', color: 'text.muted' })}>
        {props.isOwn === true ? 'This browser' : kind}
      </span>
      {props.isOwn === false && !isRemoving ? (
        <div className={css({ gridColumn: '2', gridRow: '1 / 3' })}>
          <Pressable
            aria-label={`Remove ${label}`}
            kind="plain"
            size="small"
            onClick={() => {
              setRemoving(true);
            }}
            label="Remove"
          />
        </div>
      ) : null}
      {isRemoving ? (
        <ScreenRemoval
          label={label}
          onKeep={() => {
            setRemoving(false);
          }}
          screen={screen}
        />
      ) : null}
    </li>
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

  const layouts = useQuery(
    buildOperationQuery(nixie, 'screens.list-layouts', { screenID: screen.screenID }),
  );

  const removal = useMutation({
    mutationFn: async () => {
      await (screen.sessionID === null
        ? runOperation(remove, { screenID: screen.screenID })
        : runOperation(revoke, { sessionID: screen.sessionID }));
    },
  });

  return (
    <div aria-label={`Remove ${props.label}`} className={pageStyles.confirmation} role="group">
      <span>
        {screen.isSignedIn ? `This signs ${props.label} out. ` : null}
        {layouts.data === undefined
          ? null
          : formatLayouts(layouts.data.map((layout) => layout.name))}
      </span>
      {layouts.isError ? (
        <p role="alert">The saved layouts did not load. {describeRequestError(layouts.error)}</p>
      ) : null}
      <button
        disabled={removal.isPending || layouts.data === undefined}
        onClick={() => {
          removal.mutate();
        }}
        type="button"
      >
        Remove it
      </button>
      <button disabled={removal.isPending} onClick={props.onKeep} type="button">
        Keep it
      </button>
      <PressWait press={screen.sessionID === null ? remove : revoke} />
      {removal.isError ? (
        <p role="alert">{describePressError(`${props.label} is still there.`, removal.error)}</p>
      ) : null}
    </div>
  );
}

function formatLayouts(names: readonly string[]): string {
  return names.length === 0
    ? 'It has no saved layout.'
    : `Its saved layouts go for good: ${names.join(', ')}.`;
}
