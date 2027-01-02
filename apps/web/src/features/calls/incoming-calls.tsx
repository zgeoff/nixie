import { Loading, SettingRow } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { PressLink } from '../../system/links/press-link.ts';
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
    return <ReadProblem read={calls}>The calls setting did not load.</ReadProblem>;
  }

  if (calls.data?.isConnected === true) {
    return <DoNotDisturbSwitch settings={calls.data.settings} />;
  }

  if (props.compact === true) {
    return null;
  }

  return calls.isPending ? (
    <Loading>Checking incoming calls…</Loading>
  ) : (
    <SettingRow
      control={() => (
        <PressLink kind="plain" label="Call settings" size="medium" to="/call-settings" />
      )}
      hint="No voice service connected."
      label="Incoming calls"
    />
  );
}
