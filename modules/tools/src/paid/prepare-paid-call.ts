import type { BudgetsContext } from '@heynixie/budgets';
import invariant from 'tiny-invariant';
import type { RegisteredTool, ToolCall } from '../types';
import { isPriceMicros } from './is-price-micros';
import type { PaidPreparation } from './types';

// Runs the tool's check and prices the call. A check that refuses ends the call and charges
// nothing. A tool that is not paid gets no plan.
export async function preparePaidCall(
  registered: RegisteredTool,
  call: ToolCall,
  budgets: BudgetsContext | undefined,
): Promise<PaidPreparation> {
  const paid = registered.definition.paid;

  if (paid === undefined) {
    return { status: 'free' };
  }

  const name = registered.definition.name;

  invariant(budgets, `the paid tool ${name} needs the budgets of the server`);

  const refusal = await paid.check?.(call.input);

  if (refusal !== undefined && refusal !== null) {
    return { status: 'ended', outcome: { status: 'ok', ...refusal } };
  }

  const priceMicros =
    typeof paid.priceMicros === 'number' ? paid.priceMicros : await paid.priceMicros(call.input);

  invariant(isPriceMicros(priceMicros), `the paid tool ${name} priced a call at ${priceMicros}`);

  return {
    status: 'plan',
    plan: {
      toolName: name,
      budgets,
      priceMicros,
      callID: call.callID,
      capCall: paid.callCap?.openCall(),
    },
  };
}
