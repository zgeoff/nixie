import { hashKey, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingConfirmation } from './coding-confirmation.tsx';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { CodingSessions } from './coding-sessions.tsx';
import { ConnectForm } from './connect-form.tsx';
import type { ConnectedService } from './types.ts';

export function CodingPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Coding</h1>
        <Link className={pageStyles.sectionLink} to="/coding-service">
          Coding service
        </Link>
      </div>
      <ServiceDetails canEdit={false} />
      <CodingSessions />
    </main>
  );
}

export function CodingServicePage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Coding service</h1>
        <BackLink to="/coding" label="Coding" />
      </div>
      <ServiceDetails canEdit />
    </main>
  );
}

interface ServiceDetailsProps {
  readonly canEdit: boolean;
}

function ServiceDetails(props: ServiceDetailsProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'coding.read-service', {}));
  const service = read.data?.service ?? null;
  const catchingUp = useCatchingUp('coding.read-service');
  const canChange = read.isSuccess && read.fetchStatus === 'idle' && !catchingUp;

  return (
    <>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the coding service…
        </p>
      ) : null}
      {read.isError ? (
        <CodingLoadFailure
          error={read.error}
          onRetry={() => {
            void read.refetch();
          }}
          sentence="The coding service did not load."
        />
      ) : null}
      {read.isSuccess && service === null ? <p>No coding service is connected.</p> : null}
      {service === null ? null : (
        <ServiceState
          key={hashKey([service])}
          canChange={canChange}
          service={service}
          canEdit={props.canEdit}
        />
      )}
      {!props.canEdit || read.data === undefined ? null : (
        <ConnectForm isBlocked={!canChange} service={service} />
      )}
    </>
  );
}

interface ServiceStateProps extends ServiceDetailsProps {
  readonly service: ConnectedService;
  readonly canChange: boolean;
}

function ServiceState(props: ServiceStateProps): ReactNode {
  const service = props.service;

  if (!props.canEdit) {
    return service.keyRefused === null ? (
      <p className={pageStyles.muted}>
        Connected to <strong>{service.url}</strong>
      </p>
    ) : (
      <p role="alert">
        The coding service refused its key. Update it in Coding service to resume sending messages.
      </p>
    );
  }

  return (
    <section
      className={css({
        display: 'grid',
        gap: '3',
        padding: '4',
        borderRadius: 'panel',
        backgroundColor: 'bg.slip',
        gridTemplateColumns: 'minmax(0,1fr)',
        justifyItems: 'start',
      })}
      aria-label="The connected service"
    >
      <h2 className={pageStyles.subheading}>Current connection</h2>
      <dl
        className={css({
          display: 'grid',
          gap: '1',
          gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'auto minmax(0,1fr)' },
          columnGap: '4',
          minWidth: '0',
          width: 'full',
          '& dt': { textStyle: 'noteStrong', color: 'text.muted' },
          '& dd': { paddingBottom: '1', overflowWrap: 'anywhere' },
        })}
      >
        <dt>Service</dt>
        <dd>{service.url}</dd>
        <dt>Signed in as</dt>
        <dd>{service.principal}</dd>
        <dt>Machines</dt>
        <dd className={css({ display: 'flex', flexWrap: 'wrap', gap: '2' })}>
          {service.targets.map((target, index) => (
            <span
              key={target}
              className={css({
                backgroundColor: 'bg.card',
                borderRadius: 'panelField',
                paddingInline: '2',
                textStyle: 'note',
              })}
            >
              {target}
              {index === 0 ? ' (default)' : null}
            </span>
          ))}
        </dd>
        <dt>Agent</dt>
        <dd>{service.agent ?? 'Service default'}</dd>
        {service.within === null ? null : (
          <>
            <dt>Private range</dt>
            <dd>{service.within}</dd>
          </>
        )}
      </dl>
      {service.keyRefused === null ? null : (
        <p role="alert">
          The service refused the key: {service.keyRefused}. Paste a new key. Until then, what nixie
          sends to a session waits.
        </p>
      )}
      {props.canChange ? (
        <CodingConfirmation
          heading="Disconnect the coding service?"
          keepLabel="Keep it"
          label="Disconnect"
          question="nixie will erase its key and stop following these sessions. The sessions keep running."
          failure="It did not disconnect."
          input={{}}
          confirmLabel="Disconnect it"
          operation="coding.disconnect"
          shown={service}
          shownBy="coding.read-service"
        />
      ) : null}
    </section>
  );
}
