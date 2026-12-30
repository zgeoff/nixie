const storeName = 'files';

// Runs one request on the browser's database of unsent files, and answers once it is on disk.
export async function runFilesRequest<T>(
  mode: IDBTransactionMode,
  makeRequest: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await waitForRequest(createOpenRequest());

  try {
    const transaction = database.transaction(storeName, mode);

    const result = await waitForRequest(makeRequest(transaction.objectStore(storeName)));

    await waitForCommit(transaction);

    return result;
  } finally {
    database.close();
  }
}

function waitForRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => {
      resolve(request.result);
    });

    request.addEventListener('error', () => {
      reject(request.error ?? new Error('the unsent files request failed'));
    });
  });
}

function createOpenRequest(): IDBOpenDBRequest {
  const request = globalThis.indexedDB.open('nixie-unsent', 1);

  request.addEventListener('upgradeneeded', () => {
    request.result.createObjectStore(storeName);
  });

  return request;
}

function waitForCommit(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => {
      resolve();
    });

    transaction.addEventListener('abort', () => {
      reject(transaction.error ?? new Error('the unsent files transaction aborted'));
    });
  });
}
