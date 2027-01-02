import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ClientForm } from './client-form.tsx';
import { ConnectAccount } from './connect-account.tsx';
import { NixieAddresses } from './nixie-addresses.tsx';
import type { GoogleSetup } from './types.ts';

export interface SetupStepsProps {
  readonly setup: GoogleSetup;
}

const steps = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  counterReset: 'step',
  listStyleType: 'none',
  '& > li': {
    counterIncrement: 'step',
    paddingBlock: '4',
    borderTopWidth: '1px',
    borderColor: 'border.hairline',
  },
  '& h3': {
    display: 'flex',
    alignItems: 'center',
    gap: '3',
    textStyle: 'panelTitle',
    marginBottom: '2',
  },
  '& h3::before': {
    content: 'counter(step)',
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: '32px',
    height: '30px',
    borderRadius: 'block',
    backgroundColor: 'bright.sky',
    color: 'text.onBright',
    borderWidth: '1.5px',
    borderColor: 'border.block',
  },
  '& > li:nth-last-child(-n + 2) h3::before': { backgroundColor: 'bright.pink' },
  '& p': { maxWidth: '68ch' },
});

export function SetupSteps(props: SetupStepsProps): ReactNode {
  return (
    <ol aria-label="Setup steps" className={steps}>
      <Step title="Create a Google Cloud project">
        <p>
          Create one project for this nixie alone. When you end one sign-in, Google ends the
          sign-ins of every client in the project.
        </p>
        <ConsoleLinks links={[{ label: 'Create a project', path: '/projectcreate' }]} />
      </Step>
      <Step title="Turn on the APIs">
        <p>In that project, enable all five APIs.</p>
        <ConsoleLinks
          links={[
            { label: 'Gmail API', path: '/apis/library/gmail.googleapis.com' },
            { label: 'Google Calendar API', path: '/apis/library/calendar-json.googleapis.com' },
            { label: 'Google Drive API', path: '/apis/library/drive.googleapis.com' },
            { label: 'Google Docs API', path: '/apis/library/docs.googleapis.com' },
            { label: 'Google Sheets API', path: '/apis/library/sheets.googleapis.com' },
          ]}
        />
      </Step>
      <Step title="Fill in the consent screen">
        <p>
          Give an app name, your email address, and the addresses of a home page and a privacy
          policy on a domain you control. Google asks for both pages before you can publish.
        </p>
        <ConsoleLinks links={[{ label: 'Branding', path: '/auth/branding' }]} />
      </Step>
      <Step title="Publish the app">
        <p>
          Choose External, then publish the app with no test users. While it's in testing, Google
          ends each sign-in after 7 days. nixie asks for all of Drive, so connect Google again after
          you publish.
        </p>
        <ConsoleLinks links={[{ label: 'Audience', path: '/auth/audience' }]} />
      </Step>
      <Step title="Create a web client">
        <p>
          Create a client of the type Web application. Give it nixie's return address as its only
          redirect URI, and nixie's web origin as its JavaScript origin.
        </p>
        <ConsoleLinks links={[{ label: 'Clients', path: '/auth/clients' }]} />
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
            Choose “Connect a Google account” at the top of this page. To renew a sign-in, choose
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
      <h3>{props.title}</h3>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr)',
          gap: '2',
          paddingInlineStart: { md: '44px' },
        })}
      >
        {props.children}
      </div>
    </li>
  );
}

interface ConsoleLinksProps {
  readonly links: readonly { readonly label: string; readonly path: string }[];
}

const consoleURL = 'https://console.cloud.google.com';

function ConsoleLinks(props: ConsoleLinksProps): ReactNode {
  return (
    <div
      role={props.links.length > 1 ? 'group' : undefined}
      aria-label={props.links.length > 1 ? 'Google APIs' : undefined}
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        columnGap: '5',
        alignItems: 'center',
        '&[role=group]': {
          display: 'grid',
          gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'repeat(2,minmax(0,1fr))' },
          '& > a': {
            minHeight: '44px',
            justifyContent: 'space-between',
            gap: '2',
            borderBottomWidth: '1px',
            borderColor: 'border.hairline',
            textStyle: 'menuPlace',
          },
        },
        '& > a': {
          display: 'inline-flex',
          alignItems: 'center',
          minHeight: { base: '32px', _touch: '44px' },
        },
      })}
    >
      {props.links.map((link) => (
        <a
          className={pageStyles.link}
          href={`${consoleURL}${link.path}`}
          key={link.path}
          rel="noreferrer noopener"
          target="_blank"
        >
          {link.label}
          {props.links.length > 1 ? (
            <span aria-hidden="true" className={css({ _after: { content: '"↗"' } })} />
          ) : null}
        </a>
      ))}
    </div>
  );
}
