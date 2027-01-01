import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { describeWrongTargets } from './describe-wrong-targets.ts';
import { parseTargets } from './parse-targets.ts';
import type { ConnectedService } from './types.ts';
import { useCodingRefresh } from './use-coding-refresh.ts';

export interface ConnectFormProps {
  // what is connected already, which the form then changes
  readonly service: ConnectedService | null;
}

interface Draft {
  readonly url: string;
  readonly principal: string;
  readonly targets: string;
  readonly agent: string;
  readonly within: string;
}

const FIELDS = [
  { name: 'url', placeholder: 'https://coding.example.org', label: 'Address', isNeeded: true },
  {
    name: 'principal',
    placeholder: 'nixie',
    label: 'The name nixie signs in with',
    isNeeded: true,
  },
  {
    name: 'targets',
    placeholder: 'laptop, desktop',
    label: 'Machines, the usual one first',
    isNeeded: true,
  },
  {
    name: 'agent',
    placeholder: 'Use the service default',
    label: 'The usual coding agent, if not the service’s own',
    isNeeded: false,
  },
  {
    name: 'within',
    placeholder: '192.168.1.0/24',
    label: 'Private range, if the service is in one',
    isNeeded: false,
  },
] as const;

// Takes the service's address, a pasted key and the machines nixie may use. The page drops the key
// once nixie has it.
export function ConnectForm(props: ConnectFormProps): ReactNode {
  const refresh = useCodingRefresh();
  const [draft, setDraft] = useState<Draft>(() => buildDraft(props.service));
  const [isSaved, setSaved] = useState(false);
  const [isHeldBack, setHeldBack] = useState(false);
  const targets = parseTargets(draft.targets);
  const wrongTargets = describeWrongTargets(targets);
  const agent = draft.agent.trim();
  const within = draft.within.trim();

  const connect = useSecretSave('coding.connect', props.service, {
    onSaved: (saved) => {
      setSaved(
        draft.url.trim() === saved.url &&
          draft.principal === saved.principal &&
          targets.join('\n') === saved.targets.join('\n') &&
          agent === (saved.agent ?? '') &&
          within === (saved.within ?? ''),
      );
    },
    refresh,
  });

  const isReady =
    targets.length > 0 &&
    [draft.url, connect.secret, draft.principal].every((value) => value.trim() !== '');

  return (
    <form
      aria-label="Connect the coding service"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        setSaved(false);
        setHeldBack(wrongTargets !== null);

        if (wrongTargets !== null) {
          connect.reset();

          return;
        }

        connect.mutate({
          url: draft.url.trim(),
          key: connect.secret,
          principal: draft.principal,
          targets,
          ...(agent === '' ? {} : { agent }),
          ...(within === '' ? {} : { within }),
        });
      }}
    >
      <TextField
        label="Key"
        placeholder="Paste the service key"
        autoComplete="off"
        onChange={(event) => {
          connect.setSecret(event.target.value);
        }}
        type="password"
        value={connect.secret}
      />
      {FIELDS.map((field) => (
        <TextField
          key={field.name}
          label={field.label}
          onChange={(event) => {
            setDraft({ ...draft, [field.name]: event.target.value });
          }}
          placeholder={field.placeholder}
          autoCapitalize="none"
          spellCheck={false}
          hint={field.name === 'targets' ? 'Separate machine names with commas.' : undefined}
          required={field.isNeeded}
          value={draft[field.name]}
        />
      ))}
      <div>
        <Pressable
          kind="sky"
          size="medium"
          label={connect.isPending ? 'Connecting…' : 'Save'}
          disabled={connect.isPending || !isReady}
          type="submit"
        />
      </div>
      <PressWait press={connect.press} />
      {isHeldBack && wrongTargets !== null ? (
        <p role="alert">The coding service was not connected. {wrongTargets}</p>
      ) : null}
      {isSaved && !connect.isPending ? <p role="status">Saved.</p> : null}
      {connect.error === null ? null : (
        <p role="alert">
          {describePressError('The coding service was not connected.', connect.error)}
        </p>
      )}
    </form>
  );
}

function buildDraft(service: ConnectedService | null): Draft {
  return {
    url: service?.url ?? '',
    principal: service?.principal ?? 'nixie',
    targets: service?.targets.join(', ') ?? '',
    agent: service?.agent ?? '',
    within: service?.within ?? '',
  };
}
