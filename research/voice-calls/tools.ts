export interface RequestItem {
  name: string;
  arguments: string;
  id: string;
}

const descriptions = {
  calendar: 'Read the invented Friday calendar.',
  recent_text:
    'Read the two train options previously discussed over text. Use only for a reference to that exchange.',
  platform:
    'Find a platform after recent_text returns the train code in a previous round. Never guess the code.',
  start_task: 'Simulate a background investigation and return its status. No actual work runs.',
};
export const tools = Object.entries(descriptions).map(([name, description]) => ({
  type: 'function',
  name,
  description,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: name === 'platform' ? { code: { type: 'string' } } : {},
    required: name === 'platform' ? ['code'] : [],
  },
}));

interface Outcome {
  text: string;
  allowed: boolean;
}
const refused = {
  text: 'Request refused. Check the required arguments and previous results.',
  allowed: false,
};

function runTool(request: RequestItem, hasTrains: boolean): Outcome {
  let input;
  try {
    input = JSON.parse(request.arguments);
  } catch {
    return refused;
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return refused;
  const fields = Object.keys(input);
  if (request.name === 'platform') {
    if (!hasTrains || fields.length !== 1) return refused;
    if (input.code === 'MB') return { allowed: true, text: 'Platform seven.' };
    if (input.code === 'AJ') return { allowed: true, text: 'Platform three.' };
    return refused;
  }
  if (fields.length) return refused;
  if (request.name === 'recent_text')
    return {
      allowed: true,
      text: 'First train via Cedar Junction, code AJ. Second train via Maple Bay, code MB.',
    };
  if (request.name === 'calendar')
    return { allowed: true, text: 'Only one appointment on Friday. Pottery at 2 PM.' };
  if (request.name === 'start_task')
    return {
      allowed: true,
      text: 'Demo task 29 started. The report is pending. No real work runs.',
    };
  return refused;
}

export function createToolRunner() {
  const cache = new Map<string, Outcome>();
  let hasTrains = false;
  return (requests: RequestItem[]) => {
    const results = requests.map((request) => {
      const cached = cache.get(request.id);
      if (cached) return cached;
      const result = runTool(request, hasTrains);
      cache.set(request.id, result);
      return result;
    });
    if (
      requests.some((request, index) => request.name === 'recent_text' && results[index]?.allowed)
    )
      hasTrains = true;
    return results;
  };
}
