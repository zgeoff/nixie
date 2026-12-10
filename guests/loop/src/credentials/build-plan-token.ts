import { brokerPlaceholder } from '@heynixie/wire/guest';

export interface PlanLogin {
  readonly accountID: string;
  readonly planType: string;
}

// The unsigned token that the provider package reads a ChatGPT plan's account from. It holds no
// secret and no time, and the broker replaces it. The package decodes the payload with atob, so the
// payload is standard base64, not base64url.
export function buildPlanToken(login: PlanLogin): string {
  const header = { alg: 'none', typ: 'JWT' };

  const payload = {
    'https://api.openai.com/auth': {
      chatgpt_account_id: login.accountID,
      chatgpt_plan_type: login.planType,
    },
  };

  return `${encodeSegment(header)}.${encodeSegment(payload)}.${brokerPlaceholder}`;
}

function encodeSegment(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64');
}
