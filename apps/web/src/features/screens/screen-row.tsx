import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatShowing } from './format-showing.ts';
import { ScreenSwitch } from './screen-switch.tsx';
import type { ListedScreen, ListedWidget } from './types.ts';

export interface ScreenRowProps {
  readonly screen: ListedScreen;
  readonly widgets: readonly ListedWidget[];

  // whether it is the screen of this browser
  readonly isOwn: boolean;

  // whether another screen has the same name
  readonly hasTwin: boolean;
}

// One screen, with what it shows and the way to take it away. Only a screen itself switches on or off.
export function ScreenRow(props: ScreenRowProps): ReactNode {
  const screen = props.screen;
  const [isRemoving, setRemoving] = useState(false);
  const label = props.hasTwin ? `${screen.name} (${screen.screenID})` : screen.name;

  return (
    <li className={pageStyles.row}>
      <strong>{label}</strong>
      <span className={pageStyles.muted}>
        {props.isOwn ? 'This browser' : formatKind(screen)} · {formatShowing(screen, props.widgets)}
        {screen.isOnline ? null : (
          <>
            {' · offline'}
            {screen.offlineSince === null ? null : (
              <>
                {' since '}
                <ShownTime atMs={screen.offlineSince} />
              </>
            )}
          </>
        )}
      </span>
      <div className={pageStyles.actions}>
        {props.isOwn ? (
          <>
            <Link className={pageStyles.link} to="/screen">
              Fill the window
            </Link>
            <ScreenSwitch isOn={screen.isOn} />
          </>
        ) : null}
        {props.isOwn || isRemoving ? null : (
          <button
            aria-label={`Remove ${label}`}
            className={pageStyles.button}
            onClick={() => {
              setRemoving(true);
            }}
            type="button"
          >
            Remove
          </button>
        )}
      </div>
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

function formatKind(screen: ListedScreen): string {
  const kind = screen.kind === 'screen' ? 'Wall screen' : 'Browser';

  return screen.isSignedIn ? kind : `${kind} · signed out`;
}

interface ScreenRemovalProps {
  readonly screen: ListedScreen;
  readonly label: string;
  readonly onKeep: () => void;
}

// Signs the screen out, which takes it off the list, or takes one off that is signed out already.
function ScreenRemoval(props: ScreenRemovalProps): ReactNode {
  const screen = props.screen;
  const revoke = usePress('devices.revoke', screen);
  const remove = usePress('screens.remove', screen);
  const layouts = screen.savedLayouts.map((layout) => layout.name);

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
        {layouts.length === 0
          ? 'It has no saved layout.'
          : `Its saved layouts go for good: ${layouts.join(', ')}.`}
      </span>
      <button
        disabled={removal.isPending}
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
