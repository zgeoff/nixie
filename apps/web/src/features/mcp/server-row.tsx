import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { DisconnectControl } from './disconnect-control.tsx';
import { formatServerAccess } from './format-server-access.ts';
import { ReturnAddress } from './return-address.tsx';
import { ServerForm } from './server-form.tsx';
import { SignInControl } from './sign-in-control.tsx';
import type { ShownServer } from './types.ts';

export interface ServerRowProps {
  readonly server: ShownServer;
  readonly isOnly: boolean;
  readonly returnURL: string | null;
}

// One server: how it is connected, what keeps it from working, and each tool it offers.
export function ServerRow(props: ServerRowProps): ReactNode {
  const server = props.server;
  const [opened, setOpened] = useState<'change' | 'disconnect' | null>(null);

  return (
    <li
      aria-label={server.name}
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '2',
        paddingBlock: '4',
        borderBottomWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <div className={pageStyles.rowHeader}>
        <div className={pageStyles.actions}>
          <h2 className={css({ textStyle: 'panelTitle' })}>{server.name}</h2>
          <span className={css({ textStyle: 'noteStrong', color: 'text.muted' })}>
            {formatServerAccess(server)}
          </span>
        </div>
        <div className={pageStyles.actions}>
          {server.access === 'key' ? null : (
            <SignInControl returnURL={props.returnURL} server={server} />
          )}
          <ActionMenu
            label={`Actions for ${server.name}`}
            items={[
              {
                label: 'Change',
                onSelect: () => {
                  setOpened('change');
                },
              },
              {
                label: 'Disconnect',
                onSelect: () => {
                  setOpened('disconnect');
                },
              },
            ]}
          />
        </div>
      </div>
      {opened === 'disconnect' ? (
        <DisconnectControl
          server={server}
          onClose={() => {
            setOpened(null);
          }}
        />
      ) : null}
      {server.about === null ? null : <span>{server.about}</span>}
      <span className={pageStyles.muted}>
        {server.url}
        {server.within === null ? null : `, in the private network ${server.within}`}
      </span>
      {server.signIn === null ? null : (
        <p className={pageStyles.muted}>
          <strong>Requested scopes</strong>{' '}
          {server.signIn.scopes.length === 0 ? 'None specified' : server.signIn.scopes.join(', ')}
        </p>
      )}
      {server.access !== 'key' &&
      (server.access === 'needs-sign-in' || props.returnURL === null) ? (
        <ReturnAddress returnURL={props.returnURL} />
      ) : null}
      {server.trouble === null ? null : (
        <p role="status">
          {server.isUnhealthy
            ? 'nixie keeps failing to list its tools'
            : 'nixie could not list its tools'}
          : {server.trouble.reason}. It tries again <ShownTime atMs={server.trouble.nextTryAtMs} />.
        </p>
      )}
      {opened === 'change' ? (
        <ServerForm
          onClose={() => {
            setOpened(null);
          }}
          returnURL={props.returnURL}
          server={server}
        />
      ) : null}
      <ServerTools server={server} isOnly={props.isOnly} />
    </li>
  );
}

interface ServerToolsProps {
  readonly isOnly: boolean;
  readonly server: ShownServer;
}

function ServerTools(props: ServerToolsProps): ReactNode {
  const server = props.server;

  if (server.tools === null) {
    return server.access === 'needs-sign-in' ? null : (
      <p className={pageStyles.muted}>nixie has not listed its tools yet.</p>
    );
  }

  const count = server.tools.length;
  const changes = server.tools.filter((tool) => !tool.isReadOnly).length;
  const unavailable = server.gone.length + server.leftOut.length;

  if (count === 0 && unavailable === 0) {
    return <p className={pageStyles.muted}>This server offers no tools.</p>;
  }

  return (
    <Disclosure
      open={props.isOnly && count + unavailable <= 3}
      label={count === 1 ? '1 tool' : `${String(count)} tools`}
      detail={[
        ...(count === 0
          ? []
          : [changes === 0 ? 'Read only' : `${String(changes)} can make changes`]),
        ...(unavailable === 0 ? [] : [`${String(unavailable)} unavailable`]),
      ].join(', ')}
    >
      <ul
        aria-label={`Tools of ${server.name}`}
        className={css({
          display: 'grid',
          listStyleType: 'none',
          paddingInline: '3',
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
    </Disclosure>
  );
}
