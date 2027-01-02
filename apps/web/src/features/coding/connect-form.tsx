import {
  FieldGrid,
  Inline,
  Notice,
  Pressable,
  Section,
  Stack,
  TextField,
} from '@heynixie/design-system';
import { hashKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { describeWrongTargets } from './describe-wrong-targets.ts';
import { parseTargets } from './parse-targets.ts';
import type { ConnectedService } from './types.ts';
import { useCodingRefresh } from './use-coding-refresh.ts';

export interface ConnectFormProps {
  // what is connected already, which the form then changes
  readonly service: ConnectedService | null;
  readonly isBlocked?: boolean;
}

interface Draft {
  readonly url: string;
  readonly principal: string;
  readonly targets: string;
  readonly agent: string;
  readonly within: string;
}

// Takes the service's address, a pasted key and the machines nixie may use. The page drops the key
// once nixie has it.
export function ConnectForm(props: ConnectFormProps): ReactNode {
  const refresh = useCodingRefresh();
  const revision = hashKey([props.service]);
  const [source, setSource] = useState(revision);
  const [draft, setDraft] = useState<Draft>(() => buildDraft(props.service));
  const [isSaved, setSaved] = useState(false);
  const [isHeldBack, setHeldBack] = useState(false);
  const targets = parseTargets(draft.targets);
  const wrongTargets = describeWrongTargets(targets);
  const url = draft.url.trim();
  const principal = draft.principal.trim();
  const agent = draft.agent.trim();
  const within = draft.within.trim();

  const connect = useSecretSave('coding.connect', props.service, {
    onSaved: (saved) => {
      setSaved(
        url === saved.url &&
          principal === saved.principal &&
          targets.join('\n') === saved.targets.join('\n') &&
          agent === (saved.agent ?? '') &&
          within === (saved.within ?? ''),
      );
    },
    refresh,
  });

  const [hasEdits, setEdits] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const isOwnChange = submitted === revision && connect.error === null;
  const hasConflict = source !== revision && hasEdits && !isSaved && !isOwnChange;

  if (source !== revision && !hasConflict) {
    setSource(revision);
    setSubmitted(null);

    if (!isOwnChange || isSaved) {
      setDraft(buildDraft(props.service));
      setSaved(isOwnChange && isSaved);
      setEdits(false);
      setHeldBack(false);
    }
  }

  const change = (field: keyof Draft, value: string): void => {
    setSaved(false);
    setEdits(true);
    setDraft({ ...draft, [field]: value });
  };

  const isReady =
    !hasConflict &&
    props.isBlocked !== true &&
    !connect.isPending &&
    targets.length > 0 &&
    [draft.url, connect.secret, draft.principal].every((value) => value.trim() !== '');

  return (
    <form
      aria-label="Connect the coding service"
      onSubmit={(event) => {
        event.preventDefault();

        if (!isReady) {
          return;
        }

        setSaved(false);
        setHeldBack(wrongTargets !== null);

        if (wrongTargets !== null) {
          connect.reset();

          return;
        }

        setSubmitted(
          hashKey([
            {
              url: toStoredAddress(url),
              principal,
              targets,
              agent: agent || null,
              within: within || null,
              keyRefused: null,
            },
          ]),
        );

        connect.mutate({
          url,
          key: connect.secret,
          principal,
          targets,
          ...(agent === '' ? {} : { agent }),
          ...(within === '' ? {} : { within }),
        });
      }}
    >
      <Stack>
        <Section title={props.service === null ? 'Connect a service' : 'Change the connection'}>
          <TextField
            autoCapitalize="none"
            label="Address"
            onChange={(event) => {
              change('url', event.target.value);
            }}
            placeholder="https://coding.example.org"
            required
            spellCheck={false}
            value={draft.url}
          />
          <FieldGrid>
            <TextField
              autoCapitalize="none"
              label="The name nixie signs in with"
              onChange={(event) => {
                change('principal', event.target.value);
              }}
              placeholder="nixie"
              required
              spellCheck={false}
              value={draft.principal}
            />
            <TextField
              autoComplete="off"
              hint={props.service === null ? undefined : 'Paste the key again to save any changes.'}
              label="Key"
              onChange={(event) => {
                setSaved(false);
                setEdits(true);

                connect.setSecret(event.target.value);
              }}
              placeholder="Paste the service key"
              required
              type="password"
              value={connect.secret}
            />
          </FieldGrid>
          <TextField
            autoCapitalize="none"
            label="Private range, if the service is in one"
            onChange={(event) => {
              change('within', event.target.value);
            }}
            placeholder="192.168.1.0/24"
            spellCheck={false}
            value={draft.within}
          />
        </Section>
        <Section title="Where sessions run">
          <TextField
            autoCapitalize="none"
            label="Machines, the usual one first"
            onChange={(event) => {
              change('targets', event.target.value);
            }}
            error={
              isHeldBack && wrongTargets !== null
                ? `The coding service was not connected. ${wrongTargets}`
                : undefined
            }
            hint="Separate daemon/target pairs with commas. The first is the default."
            placeholder="studio/default, attic/default"
            required
            spellCheck={false}
            value={draft.targets}
          />
          <TextField
            autoCapitalize="none"
            label="The usual coding agent, if not the service’s own"
            onChange={(event) => {
              change('agent', event.target.value);
            }}
            placeholder="Use the service default"
            spellCheck={false}
            value={draft.agent}
          />
        </Section>
        {hasConflict ? (
          <div role="alert">
            <Notice
              action={
                <Pressable
                  disabled={connect.isPending || props.isBlocked === true}
                  kind="plain"
                  label="Discard my edits"
                  onClick={() => {
                    connect.drop();

                    setSubmitted(null);
                    setEdits(false);
                  }}
                  size="small"
                />
              }
              tone="yellow"
            >
              The connection changed while you were editing. Copy any changes you want to keep
              before loading the current settings.
            </Notice>
          </div>
        ) : null}
        <Inline>
          <Pressable
            disabled={!isReady}
            kind="sky"
            label={connect.isPending ? 'Connecting…' : 'Save'}
            size="medium"
            type="submit"
          />
          {isSaved && !connect.isPending && props.isBlocked !== true ? (
            <p role="status">Saved.</p>
          ) : null}
        </Inline>
        <PressWait press={connect.press} />
        <PressError error={connect.error}>The coding service was not connected.</PressError>
      </Stack>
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

// The connect response only gives the service ID. Compare the next read with the address
// the service keeps, but send the original address so the server can validate it.
function toStoredAddress(address: string): string {
  const url = URL.parse(address);

  return url === null ? address : url.href.replace(/\/+$/u, '').replace(/\/mcp$/u, '');
}
