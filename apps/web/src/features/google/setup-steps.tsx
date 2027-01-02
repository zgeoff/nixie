import {
  Inline,
  List,
  ListHeading,
  PressableLink,
  Row,
  Stack,
  TextLink,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { ClientForm } from './client-form.tsx';
import { ConnectAccount } from './connect-account.tsx';
import { NixieAddresses } from './nixie-addresses.tsx';
import type { GoogleSetup } from './types.ts';

export interface SetupStepsProps {
  readonly setup: GoogleSetup;
}

// Each step has its number beside the heading, and on a wide screen its words line up with the heading.
const steps = css({
  counterReset: 'step',
  listStyleType: 'none',
  '& > li': {
    alignItems: 'center',
    columnGap: '3',
    counterIncrement: 'step',
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0,1fr)',
    paddingBlock: '3',
    rowGap: '2',
    _before: {
      backgroundColor: 'bg.slip',
      borderRadius: 'block',
      content: 'counter(step)',
      display: 'grid',
      height: '32px',
      placeItems: 'center',
      textStyle: 'panelTitle',
      width: '32px',
    },
    '& > :last-child': { gridColumn: { base: '1 / -1', md: '2' } },
  },
});

export function SetupSteps(props: SetupStepsProps): ReactNode {
  return (
    <ol aria-label="Setup steps" className={steps}>
      <Step title="Create a Google Cloud project">
        <p>
          Create one project for this nixie alone. When you end one sign-in, Google ends the
          sign-ins of every client in the project.
        </p>
        <ConsoleLink label="Create a project" path="/projectcreate" />
      </Step>
      <Step title="Turn on the APIs">
        <p>In that project, enable all five APIs.</p>
        <List aria-label="Google APIs" density="compact">
          <APIRow label="Gmail API" path="gmail" />
          <APIRow label="Google Calendar API" path="calendar-json" />
          <APIRow label="Google Drive API" path="drive" />
          <APIRow label="Google Docs API" path="docs" />
          <APIRow label="Google Sheets API" path="sheets" />
        </List>
      </Step>
      <Step title="Fill in the consent screen">
        <p>
          Give an app name, your email address, and the addresses of a home page and a privacy
          policy on a domain you control. Google asks for both pages before you can publish.
        </p>
        <ConsoleLink label="Branding" path="/auth/branding" />
      </Step>
      <Step title="Publish the app">
        <p>
          Choose External, then publish the app with no test users. While it's in testing, Google
          ends each sign-in after 7 days. nixie asks for all of Drive, so connect Google again after
          you publish.
        </p>
        <ConsoleLink label="Audience" path="/auth/audience" />
      </Step>
      <Step title="Create a web client">
        <p>
          Create a client of the type Web application. Give it nixie's return address as its only
          redirect URI, and nixie's web origin as its JavaScript origin.
        </p>
        <ConsoleLink label="Clients" path="/auth/clients" />
        <NixieAddresses setup={props.setup} />
        {props.setup.clientID === null ? (
          <>
            <p>Then paste its client ID and its secret here.</p>
            <ClientForm setup={props.setup} />
          </>
        ) : null}
      </Step>
      <Step title="Connect an account">
        {props.setup.clientID === null ? (
          <ConnectAccount canSignIn={false} needsClient />
        ) : (
          <p>
            Choose “Connect a Google account” under “Your accounts”. To renew a sign-in, choose
            “Sign in again” beside that account.
          </p>
        )}
      </Step>
    </ol>
  );
}

interface StepProps {
  readonly title: string;
  readonly children: ReactNode;
}

function Step(props: StepProps): ReactNode {
  return (
    <li aria-label={props.title}>
      <ListHeading level={3} size="group" title={props.title} />
      <Stack gap="tight">{props.children}</Stack>
    </li>
  );
}

interface ConsoleLinkProps {
  readonly label: string;
  readonly path: string;
}

const consoleURL = 'https://console.cloud.google.com';
const outside = { rel: 'noreferrer noopener', target: '_blank' } as const;

function ConsoleLink(props: ConsoleLinkProps): ReactNode {
  return (
    <Inline>
      <PressableLink
        {...outside}
        arrow
        href={`${consoleURL}${props.path}`}
        kind="plain"
        label={props.label}
        size="small"
      />
    </Inline>
  );
}

// One API a row, so that a finger has the whole row to press.
function APIRow(props: ConsoleLinkProps): ReactNode {
  return (
    <Row
      end={<span aria-hidden="true">↗</span>}
      linkArea="row"
      title={
        <TextLink {...outside} href={`${consoleURL}/apis/library/${props.path}.googleapis.com`}>
          {props.label}
        </TextLink>
      }
    />
  );
}
