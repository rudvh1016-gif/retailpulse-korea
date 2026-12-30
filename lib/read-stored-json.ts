// Embedded browsers may support AbortController but not AbortSignal's
// newer throwIfAborted(), timeout() or any() methods.
function checkAbort(signal: AbortSignal) {
  if (signal.aborted) throw signal.reason ?? new DOMException('Stored read cancelled', 'AbortError');
}

/** Read an existing JSON endpoint with one deadline covering headers AND body.
 * Cancellation from an unmounted view remains separate from a timed-out read.
 * No retry, provider request or cache-policy change is introduced here. */
export async function readStoredJson<T>(url: string, {acceptNotFound, ...init}: RequestInit & {acceptNotFound?: boolean} = {}, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) cancel();
  else init.signal?.addEventListener('abort', cancel, {once: true});
  const timer = setTimeout(() => controller.abort(new DOMException('Stored read timed out', 'TimeoutError')), timeoutMs);
  try {
    checkAbort(controller.signal);
    const response = await fetch(url, {...init, signal: controller.signal});
    if (!response.ok && !(acceptNotFound && response.status === 404)) throw Object.assign(new Error('STORED_READ_FAILED'),{status:response.status});
    const value = await response.json() as T;
    checkAbort(controller.signal);
    return value;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', cancel);
  }
}
