import { hashKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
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
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '5',
        '& section': {
          display: 'grid',
          alignItems: 'start',
          gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0,1fr) minmax(0,2fr)' },
          gap: '4',
          borderTopWidth: '1px',
          borderColor: 'border.hairline',
          paddingTop: '4',
        },
        '& section > div': { minWidth: '0' },
      })}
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
      <section aria-label="Connection">
        <h2 className={pageStyles.subheading}>
          {props.service === null ? 'Connect a service' : 'Change the connection'}
        </h2>
        <div className={pageStyles.stack}>
          <TextField
            label="Address"
            placeholder="https://coding.example.org"
            required
            autoCapitalize="none"
            spellCheck={false}
            value={draft.url}
            onChange={(event) => {
              change('url', event.target.value);
            }}
          />
          <div
            className={css({
              display: 'grid',
              gap: '4',
              gridTemplateColumns: { md: 'repeat(2,minmax(0,1fr))' },
            })}
          >
            <TextField
              label="The name nixie signs in with"
              placeholder="nixie"
              required
              autoCapitalize="none"
              spellCheck={false}
              value={draft.principal}
              onChange={(event) => {
                change('principal', event.target.value);
              }}
            />
            <TextField
              label="Key"
              required
              hint={props.service === null ? undefined : 'Paste the key again to save any changes.'}
              placeholder="Paste the service key"
              autoComplete="off"
              onChange={(event) => {
                setSaved(false);
                setEdits(true);

                connect.setSecret(event.target.value);
              }}
              type="password"
              value={connect.secret}
            />
          </div>
          <TextField
            label="Private range, if the service is in one"
            placeholder="192.168.1.0/24"
            autoCapitalize="none"
            spellCheck={false}
            value={draft.within}
            onChange={(event) => {
              change('within', event.target.value);
            }}
          />
        </div>
      </section>
      <section aria-label="Where sessions run">
        <h2 className={pageStyles.subheading}>Where sessions run</h2>
        <div className={pageStyles.stack}>
          <TextField
            label="Machines, the usual one first"
            required
            placeholder="studio/default, attic/default"
            autoCapitalize="none"
            spellCheck={false}
            value={draft.targets}
            hint="Separate daemon/target pairs with commas. The first is the default."
            {...(isHeldBack && wrongTargets !== null
              ? { error: `The coding service was not connected. ${wrongTargets}` }
              : {})}
            onChange={(event) => {
              change('targets', event.target.value);
            }}
          />
          <TextField
            label="The usual coding agent, if not the service’s own"
            placeholder="Use the service default"
            autoCapitalize="none"
            spellCheck={false}
            value={draft.agent}
            onChange={(event) => {
              change('agent', event.target.value);
            }}
          />
        </div>
      </section>
      {hasConflict ? (
        <div className={pageStyles.stack}>
          <p role="alert">
            The connection changed while you were editing. Copy any changes you want to keep before
            loading the current settings.
          </p>
          <div>
            <Pressable
              kind="plain"
              size="small"
              label="Discard my edits"
              disabled={connect.isPending || props.isBlocked === true}
              onClick={() => {
                connect.drop();

                setSubmitted(null);
                setEdits(false);
              }}
            />
          </div>
        </div>
      ) : null}
      <div>
        <Pressable
          kind="sky"
          size="medium"
          label={connect.isPending ? 'Connecting…' : 'Save'}
          disabled={!isReady}
          type="submit"
        />
      </div>
      <PressWait press={connect.press} />

      {isSaved && !connect.isPending && props.isBlocked !== true ? (
        <p role="status">Saved.</p>
      ) : null}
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

// The connect response only gives the service ID. Compare the next read with the address
// the service keeps, but send the original address so the server can validate it.
function toStoredAddress(address: string): string {
  const url = URL.parse(address);

  return url === null ? address : url.href.replace(/\/+$/u, '').replace(/\/mcp$/u, '');
}
