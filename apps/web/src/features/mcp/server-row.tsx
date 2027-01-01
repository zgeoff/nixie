import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { DisconnectControl } from './disconnect-control.tsx';
import { formatServerAccess } from './format-server-access.ts';
import { ServerForm } from './server-form.tsx';
import { SignInControl } from './sign-in-control.tsx';
import type { ShownServer } from './types.ts';

export interface ServerRowProps {
  readonly server: ShownServer;
  readonly returnURL: string | null;
}

// One server: how it is connected, what keeps it from working, and each tool it offers.
export function ServerRow(props: ServerRowProps): ReactNode {
  const server = props.server;
  const [isChanging, setChanging] = useState(false);

  return (
    <li aria-label={server.name} className={pageStyles.row}>
      <strong className={css({ textStyle: 'panelTitle' })}>{server.name}</strong>
      {server.about === null ? null : <span>{server.about}</span>}
      <span className={pageStyles.muted}>
        {server.url}
        {server.within === null ? null : `, in the private network ${server.within}`}
      </span>
      <span className={pageStyles.muted}>{formatServerAccess(server)}</span>
      {server.trouble === null ? null : (
        <p role="status">
          {server.isUnhealthy
            ? 'nixie keeps failing to list its tools'
            : 'nixie could not list its tools'}
          : {server.trouble.reason}. It tries again <ShownTime atMs={server.trouble.nextTryAtMs} />.
        </p>
      )}
      <ServerTools server={server} />
      {isChanging ? (
        <ServerForm
          onClose={() => {
            setChanging(false);
          }}
          returnURL={props.returnURL}
          server={server}
        />
      ) : (
        <div className={pageStyles.actions}>
          {server.access === 'key' ? null : (
            <SignInControl returnURL={props.returnURL} server={server} />
          )}
          <button
            className={pageStyles.button}
            onClick={() => {
              setChanging(true);
            }}
            type="button"
          >
            Change
          </button>
          <DisconnectControl server={server} />
        </div>
      )}
    </li>
  );
}

interface ServerToolsProps {
  readonly server: ShownServer;
}

function ServerTools(props: ServerToolsProps): ReactNode {
  const server = props.server;

  if (server.tools === null) {
    return server.access === 'needs-sign-in' ? null : (
      <p className={pageStyles.muted}>nixie has not listed its tools yet.</p>
    );
  }

  return (
    <ul
      aria-label={`Tools of ${server.name}`}
      className={css({
        display: 'grid',
        listStyleType: 'none',
        paddingBlock: '3',
        '& li': {
          display: 'flex',
          flexWrap: 'wrap',
          gap: '2',
          justifyContent: 'space-between',
          borderTopWidth: '1px',
          paddingBlock: '2',
        },
      })}
    >
      {server.tools.length === 0 ? <li>It offers no tools.</li> : null}
      {server.tools.map((tool) => (
        <li key={`tool ${tool.name}`}>
          {tool.name}{' '}
          <span className={pageStyles.muted}>
            {tool.isReadOnly ? 'only reads' : 'changes things'}
          </span>
        </li>
      ))}
      {server.leftOut.map((tool, index) => (
        <li key={`left out ${String(index)}`}>
          {tool.name} <span className={pageStyles.muted}>left out, because {tool.reason}</span>
        </li>
      ))}
      {server.gone.map((name) => (
        <li key={`gone ${name}`}>
          {name} <span className={pageStyles.muted}>gone from the server</span>
        </li>
      ))}
    </ul>
  );
}
