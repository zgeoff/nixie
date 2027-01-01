import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ClientForm } from './client-form.tsx';
import { ConnectAccount } from './connect-account.tsx';
import { NixieAddresses } from './nixie-addresses.tsx';
import type { GoogleSetup } from './types.ts';

export interface SetupStepsProps {
  readonly setup: GoogleSetup;
}

const steps = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '6',
  '& > li': { paddingBlock: '3', borderTopWidth: '1px', paddingInlineStart: '2' },
  '& > li::marker': { fontFamily: 'name', fontWeight: 'bold', color: 'link' },
  listStyleType: 'decimal',
  paddingInlineStart: '5',
});

// The steps in Google's console that make a client, which the page shows until one is set.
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
        <p>Turn on the Gmail, Google Calendar, Google Drive, Google Docs and Google Sheets APIs.</p>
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
        <p>Then paste its client ID and its secret here.</p>
        <ClientForm setup={props.setup} />
      </Step>
      <Step title="Connect an account">
        <ConnectAccount setup={props.setup} />
      </Step>
    </ol>
  );
}

interface StepProps {
  readonly title: string;
  readonly children: ReactNode;
}

const stepTitle = css({ textStyle: 'panelTitle' });

function Step(props: StepProps): ReactNode {
  return (
    <li aria-label={props.title}>
      <div className={pageStyles.stack}>
        <p className={stepTitle}>{props.title}</p>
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
    <div className={pageStyles.actions}>
      {props.links.map((link) => (
        <a
          className={pageStyles.link}
          href={`${consoleURL}${link.path}`}
          key={link.path}
          rel="noreferrer noopener"
          target="_blank"
        >
          {link.label}
        </a>
      ))}
    </div>
  );
}
