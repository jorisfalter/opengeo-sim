// Decoding tiles off the main thread, shared by the building stream and the
// street lamps.

/**
 * A worker if the page can have one, the same loader in this thread if not
 * — including when the worker starts and then cannot load its script, which
 * is what a copy of the caller without its worker file next to it does.
 *
 * @param {() => Worker} makeWorker  `() => new Worker(new URL('./x.js',
 *   import.meta.url), { type: 'module' })`, written out at the caller so the
 *   bundler sees the worker's name
 * @param {() => {load: (request: object, signal?: AbortSignal) => Promise<unknown>}} makeLoader
 *   what the worker runs, for the fallback in this thread
 */
export function startLoader(makeWorker, makeLoader) {
  let fallback = null;
  const here = () => (fallback ??= makeLoader());
  try {
    const worker = makeWorker();
    const waiting = new Map();
    let next = 0;
    worker.onmessage = ({ data }) => {
      const done = waiting.get(data.id);
      if (!done) return;
      waiting.delete(data.id);
      if (data.error) {
        const error = new Error(data.error);
        error.fatal = data.fatal;
        done.reject(error);
      } else done.resolve(data.result);
    };
    // A worker that cannot load its script fails every request rather than
    // none. Those few are failed (and retried later); everything after goes
    // through the same loader in this thread.
    worker.onerror = (event) => {
      event.preventDefault?.();
      here();
      worker.terminate();
      for (const done of waiting.values()) done.reject(new Error('tile worker failed'));
      waiting.clear();
    };
    return {
      load(request, signal) {
        if (fallback) return fallback.load(request, signal);
        const id = next++;
        return new Promise((resolve, reject) => {
          waiting.set(id, { resolve, reject });
          signal?.addEventListener('abort', () => {
            if (!waiting.has(id)) return;
            waiting.delete(id);
            worker.postMessage({ abort: id });
            reject(new DOMException('aborted', 'AbortError'));
          });
          worker.postMessage({ id, ...request });
        });
      },
      stop: () => worker.terminate(),
    };
  } catch {
    return { load: (request, signal) => here().load(request, signal), stop() {} };
  }
}

/**
 * The worker side: answer `{id, ...request}` with `{id, result}` or
 * `{id, error, fatal}`, and `{abort: id}` by aborting that request.
 */
export function serveLoader(scope, loader) {
  const inFlight = new Map();
  scope.onmessage = async ({ data }) => {
    if (data.abort != null) {
      inFlight.get(data.abort)?.abort();
      return;
    }
    const control = new AbortController();
    inFlight.set(data.id, control);
    try {
      const result = await loader.load(data, control.signal);
      scope.postMessage({ id: data.id, result });
    } catch (error) {
      scope.postMessage({ id: data.id, error: String(error?.message ?? error), fatal: Boolean(error?.fatal) });
    } finally {
      inFlight.delete(data.id);
    }
  };
}
