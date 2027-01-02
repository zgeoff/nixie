import {
  ActionMenu,
  Badge,
  Disclosure,
  FactList,
  List,
  Notice,
  Pressable,
  Row,
  Stack,
} from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { DisconnectControl } from './disconnect-control.tsx';
import { formatServerAccess } from './format-server-access.ts';
import { hasConnectionChanged } from './has-connection-changed.ts';
import { ReturnAddress } from './return-address.tsx';
import { ServerForm } from './server-form.tsx';
import type { ShownServer } from './types.ts';

export interface ServerRowProps {
  readonly server: ShownServer;
  readonly isOnly: boolean;
  readonly returnURL: string | null;
}

// One server: how it is connected, what keeps it from working, and each tool it offers.
export function ServerRow(props: ServerRowProps): ReactNode {
  const server = props.server;
  const needsSignIn = server.access === 'needs-sign-in';
  const find = usePress('mcp.find-sign-in', server);
  const begin = usePress('mcp.sign-in', null, 'none');
  const [opened, setOpened] = useState<'change' | 'disconnect' | null>(null);

  // Asks the server where to sign in, then opens that site in this tab. The site sends the browser
  // back to nixie, which opens this page again.
  const signIn = useMutation({
    mutationFn: async (tried: ShownServer) => {
      await runOperation(find, { server: tried.name });

      const begun = await runForValue(begin, { server: tried.name });

      globalThis.location.assign(begun.authorizeURL);
    },
  });

  // The problem of a sign-in says nothing of the connection that took its place.
  const signInError = hasConnectionChanged(signIn.variables ?? null, server) ? null : signIn.error;
  const isOpening = signIn.isPending || signIn.isSuccess;

  const close = () => {
    setOpened(null);
  };

  const facts = [
    ...(server.within === null ? [] : [{ label: 'Private network', value: server.within }]),
    ...(server.signIn === null
      ? []
      : [
          {
            label: 'Requested scopes',
            value: server.signIn.scopes.length === 0 ? 'None' : server.signIn.scopes.join(', '),
          },
        ]),
  ];

  return (
    <Row
      aria-label={server.name}
      end={
        <>
          {server.access === 'key' ? null : (
            <Pressable
              disabled={isOpening || props.returnURL === null}
              kind={needsSignIn ? 'pink' : 'plain'}
              label={isOpening ? 'Opening the sign-in site…' : pickSignInLabel(server)}
              onClick={() => {
                signIn.mutate(server);
              }}
              size="small"
            />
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
        </>
      }
      facts={
        <>
          {server.about === null ? null : <p>{server.about}</p>}
          <p>{server.url}</p>
          {needsSignIn ? null : <p>{formatServerAccess(server)}</p>}
        </>
      }
      mark={needsSignIn ? <Badge tone="pink">{formatServerAccess(server)}</Badge> : null}
      title={server.name}
      titleLevel={2}
    >
      <Stack>
        <PressWait press={find} />
        <PressWait press={begin} />
        <PressError error={signInError}>The sign-in did not start.</PressError>
        {server.trouble === null ? null : (
          <div role="status">
            <Notice tone="yellow">
              {server.isUnhealthy
                ? 'nixie keeps failing to list its tools'
                : 'nixie could not list its tools'}
              : {server.trouble.reason}. It tries again{' '}
              <ShownTime atMs={server.trouble.nextTryAtMs} />.
            </Notice>
          </div>
        )}
        {server.access !== 'key' && (needsSignIn || props.returnURL === null) ? (
          <ReturnAddress returnURL={props.returnURL} />
        ) : null}
        {facts.length === 0 ? null : <FactList facts={facts} />}
        <ServerTools server={server} isOnly={props.isOnly} />
      </Stack>
      {opened === 'change' ? (
        <ServerForm onClose={close} returnURL={props.returnURL} server={server} />
      ) : null}
      {opened === 'disconnect' ? <DisconnectControl onClose={close} server={server} /> : null}
    </Row>
  );
}

function pickSignInLabel(server: ShownServer): string {
  return server.signIn?.isEnded === true || server.access === 'signed-in'
    ? 'Sign in again'
    : 'Sign in';
}

function ServerTools(props: Pick<ServerRowProps, 'isOnly' | 'server'>): ReactNode {
  const server = props.server;

  if (server.tools === null) {
    return server.access === 'needs-sign-in' ? null : <p>nixie has not listed its tools yet.</p>;
  }

  const count = server.tools.length;
  const changes = server.tools.filter((tool) => !tool.isReadOnly).length;
  const unavailable = server.gone.length + server.leftOut.length;

  if (count === 0 && unavailable === 0) {
    return <p>This server offers no tools.</p>;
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
      <List aria-label={`Tools of ${server.name}`} density="compact">
        {server.tools.map((tool) => (
          <Row
            facts={tool.isReadOnly ? 'Only reads' : 'Changes things'}
            key={`tool ${tool.name}`}
            title={tool.name}
          />
        ))}
        {server.leftOut.map((tool, index) => (
          <Row
            facts={`Left out, because ${tool.reason}`}
            key={`left out ${String(index)}`}
            title={tool.name}
          />
        ))}
        {server.gone.map((name) => (
          <Row facts="Gone from the server" key={`gone ${name}`} title={name} />
        ))}
      </List>
    </Disclosure>
  );
}
