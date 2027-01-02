import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { DoNotDisturbSwitch } from './do-not-disturb-switch.tsx';

export function IncomingCalls(): ReactNode {
  return <CallPreference />;
}

export function IncomingCallsShortcut(): ReactNode {
  return <CallPreference compact />;
}

interface CallPreferenceProps {
  readonly compact?: boolean;
}

function CallPreference(props: CallPreferenceProps): ReactNode {
  const nixie = useNixieClient();
  const calls = useQuery(buildOperationQuery(nixie, 'calls.read', {}));

  if (calls.isError) {
    return (
      <div className={pageStyles.stack}>
        <p role="alert">Couldn’t check incoming calls. {describeRequestError(calls.error)}</p>
        <div>
          <Pressable
            label="Retry"
            kind="plain"
            size="small"
            disabled={calls.isFetching}
            onClick={() => {
              void calls.refetch();
            }}
          />
        </div>
      </div>
    );
  }

  if (calls.data?.isConnected === true) {
    return <DoNotDisturbSwitch settings={calls.data.settings} />;
  }

  if (props.compact === true) {
    return null;
  }

  return calls.isPending ? (
    <p role="status" className={pageStyles.muted}>
      Checking incoming calls…
    </p>
  ) : (
    <div className={pageStyles.rowHeader}>
      <div>
        <h2 className={pageStyles.subheading}>Incoming calls</h2>
        <p className={pageStyles.muted}>No voice service connected.</p>
      </div>
      <Link className={pageStyles.sectionLink} to="/call-settings">
        Call settings
      </Link>
    </div>
  );
}
