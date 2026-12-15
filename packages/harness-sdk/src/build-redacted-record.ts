import type { Run, TurnCall } from '@heynixie/core';
import type { Evidence, SDKTurnRecord } from './types.ts';

const REDACTED = '[redacted]';

// Removes the plan token from every string the record carries, such as an error the CLI echoed.
// A run result that still holds it after that is replaced, since its shape is the feature's own.
export function buildRedactedRecord(
  record: SDKTurnRecord,
  secret: string | undefined,
): SDKTurnRecord {
  if (secret === undefined || secret === '') {
    return record;
  }

  const redact = (text: string) => text.replaceAll(secret, REDACTED);
  const redactAll = (texts: string[]) => texts.map((text) => redact(text));

  return {
    model: redact(record.model),
    tools: redactAll(record.tools),
    calls: record.calls.map((call) => buildRedactedCall(call, secret, redact)),
    reply: redact(record.reply),
    outcome: record.outcome,
    reason: redact(record.reason),
    evidence: buildRedactedEvidence(record.evidence, redact, redactAll),
  };
}

function buildRedactedCall(
  call: TurnCall,
  secret: string,
  redact: (text: string) => string,
): TurnCall {
  const run: Run = JSON.stringify(call.run).includes(secret)
    ? { kind: 'stopped', steps: [], reason: `${REDACTED}: the run held the plan token` }
    : call.run;

  return { code: redact(call.code), run };
}

function buildRedactedEvidence(
  evidence: Evidence,
  redact: (text: string) => string,
  redactAll: (texts: string[]) => string[],
): Evidence {
  return {
    requestedModel: redact(evidence.requestedModel),
    initModel: redact(evidence.initModel),
    apiKeySource: redact(evidence.apiKeySource),
    visibleTools: redactAll(evidence.visibleTools),
    mcpServers: evidence.mcpServers.map((server) => ({
      name: redact(server.name),
      status: redact(server.status),
    })),
    skills: redactAll(evidence.skills),
    plugins: redactAll(evidence.plugins),
    toolUses: redactAll(evidence.toolUses),
    responseModels: redactAll(evidence.responseModels),
    usageModels: redactAll(evidence.usageModels),
    denied: redactAll(evidence.denied),
  };
}
