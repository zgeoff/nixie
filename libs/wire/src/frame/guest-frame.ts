import { z } from 'zod';
import { sessionPointSchema } from '../utils/session-point';
import { modelCallUsageSchema } from './model-call-usage';

const tokenCountSchema = z.int().nonnegative();
const toolUseSchema = z.object({ id: z.string(), name: z.string() }).readonly();

// The SDK sends the reasoning summary on a thinking-only message, so a message that holds only the
// reply's text has no summary.
const assistantFrameSchema = z
  .object({
    type: z.literal('assistant'),
    messageID: z.string().min(1),
    text: z.string(),
    toolUses: z.array(toolUseSchema).readonly(),
    summary: z.string().optional(),

    // The CLI's own error text, which a message that carries no model failure still holds, such as
    // an invalid request. The host keeps it for the commit and writes no live reply for it.
    isError: z.literal(true).optional(),
  })
  .readonly();

const readFrameSchema = z
  .object({
    type: z.literal('read'),
    uuids: z.array(z.uuid()).readonly(),
  })
  .readonly();

const usageSchema = z
  .object({
    inputTokens: tokenCountSchema,
    outputTokens: tokenCountSchema,
    cacheReadTokens: tokenCountSchema,
    cacheWriteTokens: tokenCountSchema,
  })
  .readonly();

const contextSchema = z
  .object({
    size: tokenCountSchema,
    window: z.int().positive(),
  })
  .readonly();

// finished: the model ended the turn. limit: the guest stopped at the model-call limit.
// interrupted: an interrupt frame stopped it. overflow: the context passed the model's window.
// stopped: any other end, such as a refusal or an output cap.
export const turnOutcomeSchema = z.enum([
  'finished',
  'stopped',
  'limit',
  'interrupted',
  'overflow',
]);

export type TurnOutcome = z.infer<typeof turnOutcomeSchema>;

const endedFrameSchema = z
  .object({
    type: z.literal('ended'),
    outcome: turnOutcomeSchema,
    boundary: sessionPointSchema.optional(),
    stopReason: z.string().nullable(),
    isError: z.boolean().optional(),
    terminalReason: z.string().optional(),
    turns: z.int().nonnegative(),
    usage: usageSchema,
    thinkingTokens: tokenCountSchema.optional(),
    context: contextSchema.optional(),

    // the model calls that an owner message cut in this turn
    cutCalls: z.int().positive().optional(),
  })
  .readonly();

const summarizedFrameSchema = z
  .object({
    type: z.literal('summarized'),
    boundary: sessionPointSchema,
    text: z.string(),
    usage: usageSchema,
  })
  .readonly();

const purgedFrameSchema = z.object({ type: z.literal('purged') }).readonly();

// The guest sends one after each model API call, so the host prices the turn as it runs.
const callFrameSchema = z
  .object({ type: z.literal('call'), usage: modelCallUsageSchema })
  .readonly();

// A model_auth failure means the model API refused the credential, so every retry fails the same
// way until the credential changes.
const turnFailedFrameSchema = z
  .object({
    type: z.literal('failed'),
    reason: z.enum(['tools_not_connected', 'session_missing', 'model_auth', 'error']),
    detail: z.string(),
  })
  .readonly();

// A quota is a rate limit whose wait the model API set too long for the CLI to retry within the
// call.
const modelAPIErrorSchema = z.enum([
  'rate_limit',
  'quota',
  'overloaded',
  'server_error',
  'billing',
  'account',
  'model_not_found',
  'unknown',
]);

export type ModelAPIErrorKind = z.infer<typeof modelAPIErrorSchema>;

const modelAPIFailedFrameSchema = z
  .object({
    type: z.literal('failed'),
    reason: z.literal('model_api'),
    error: modelAPIErrorSchema,
    detail: z.string(),
  })
  .readonly();

// The guest sends one for each tool use the model starts in its own chain, before the call reaches
// the tool route, so the host knows which model response each call came in. responseID is the model
// API's ID of that response.
const toolUseFrameSchema = z
  .object({
    type: z.literal('tool_use'),
    responseID: z.string().min(1),
    toolUseID: z.string().min(1),
  })
  .readonly();

// The model's runtime compacted its context inside the turn, so the model no longer holds what it
// read before.
const contextResetFrameSchema = z.object({ type: z.literal('context_reset') }).readonly();

const failedFrameSchema = z.discriminatedUnion('reason', [
  turnFailedFrameSchema,
  modelAPIFailedFrameSchema,
]);

export const guestFrameSchema = z.discriminatedUnion('type', [
  assistantFrameSchema,
  readFrameSchema,
  endedFrameSchema,
  summarizedFrameSchema,
  failedFrameSchema,
  purgedFrameSchema,
  callFrameSchema,
  toolUseFrameSchema,
  contextResetFrameSchema,
]);

export type GuestFrame = z.infer<typeof guestFrameSchema>;
