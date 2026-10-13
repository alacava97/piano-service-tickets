/**
 * Logs Firestore read latency so slow or stalled reads can be identified in
 * the browser console. The warning is diagnostic only; it does not cancel
 * the Firestore request or replace the eventual success/error log.
 */
export async function traceFirestoreRead(operation, reference, read) {
  const path =
    reference?.path ??
    reference?._query?.path?.canonicalString?.() ??
    reference?._query?.path?.toString?.() ??
    'unknown path';
  const label = `[Firestore] ${operation} ${path}`;
  const startedAt = performance.now();
  let slowWarning;

  console.info(`${label} started`);

  slowWarning = setTimeout(() => {
    console.warn(`${label} still pending after 5000ms`, {
      elapsedMs: Math.round(performance.now() - startedAt),
    });
  }, 5000);

  try {
    const result = await read();
    console.info(`${label} succeeded`, {
      elapsedMs: Math.round(performance.now() - startedAt),
      resultCount: Array.isArray(result?.docs) ? result.docs.length : undefined,
      exists: typeof result?.exists === 'function' ? result.exists() : undefined,
    });
    return result;
  } catch (error) {
    console.error(`${label} failed`, {
      elapsedMs: Math.round(performance.now() - startedAt),
      code: error?.code ?? 'unknown',
      message: error?.message ?? String(error),
    });
    throw error;
  } finally {
    clearTimeout(slowWarning);
  }
}
