import { toStatusError } from '../link/to-status-named-error.ts';

export async function readFileRefusal(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }

    throw toStatusError(response, `the file route answered HTTP ${String(response.status)}`, error);
  }
}
