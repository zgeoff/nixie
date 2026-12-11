import type { Transaction } from 'kysely';
import { pickPasskeyChoices } from './pick-passkey-choices';
import type { ProposalAnswerInput, SharedProposal } from './proposal-kind-handler';
import { readFreshTap } from './read-fresh-tap';
import type { AnswerRefusal, PasskeyGate } from './types';

interface PasskeyQuery {
  readonly row: SharedProposal;
  readonly answer: ProposalAnswerInput;
}

const gatedChoices = new Set(['approve', 'always_allow']);

// The passkey step, between the check of the offered choices and the kind's handler. A trust of the
// place, at read or at act, takes one on any row, because it widens the place rules. An approval of a row that needs a fresh tap takes one whatever
// its risk class says, and a host command never gives it.
export async function checkPasskey(
  tx: Transaction<unknown>,
  gate: PasskeyGate | undefined,
  query: PasskeyQuery,
): Promise<AnswerRefusal | null> {
  const tap = gatedChoices.has(query.answer.choice) ? await readFreshTap(tx, query.row) : null;

  const isGated =
    tap !== null ||
    pickPasskeyChoices(query.row).includes(query.answer.choice) ||
    query.answer.trust !== undefined;

  if (!isGated) {
    return null;
  }

  if (gate === undefined) {
    return { error: 'PASSKEY_REQUIRED' };
  }

  if (gate.kind === 'host') {
    return tap === null ? null : { error: 'PASSKEY_REQUIRED' };
  }

  return gate.check(tx, query.row, query.answer, tap);
}
