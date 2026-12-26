// Where the page of the thread that paid is: the conversation's, or its task's. null for any other
// thread.
export function linkPayerThread(
  threadID: string,
): { readonly label: string; readonly to: string } | null {
  if (threadID === 'conversation') {
    return { label: 'The conversation that made it', to: '/' };
  }

  const [area, taskID] = threadID.split('/');

  return area === 'tasks' && taskID !== undefined
    ? { label: 'The task that made it', to: `/tasks/${encodeURIComponent(taskID)}` }
    : null;
}
