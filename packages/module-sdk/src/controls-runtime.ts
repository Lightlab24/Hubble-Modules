/**
 * Loads the bundle Hubble serves to a custom page, `/api/module-controls/controls-v1.js`,
 * once for the page. Internal: `controls` and `page-kit` are the entries a module imports.
 */
let runtime: Promise<Record<string, unknown>> | undefined;
let loaded: Record<string, unknown> | undefined;

/** Rejects outside a custom page, and on a Hubble that does not serve the bundle. */
export function loadControlsRuntime(
  feature: string,
): Promise<Record<string, unknown>> {
  if (
    window.parent === window ||
    !/^\/api\/module-pages\/[A-Za-z0-9_-]{43}\/ui\//u.test(location.pathname)
  )
    return Promise.reject(
      new Error("Hubble controls require a Hubble custom page"),
    );
  runtime ??= (async () => {
    const url = new URL("/api/module-controls/controls-v1.js", location.href)
      .href;
    let bundle: Record<string, unknown>;
    try {
      bundle = (await import(/* @vite-ignore */ url)) as Record<
        string,
        unknown
      >;
    } catch (cause) {
      throw new Error(`Host does not supply ${feature}`, {
        cause,
      });
    }
    if (typeof bundle.mountSwitch !== "function")
      throw new Error(`Host does not supply ${feature}`);
    loaded = bundle;
    return bundle;
  })();
  // A failed load can be retried, for example after the host is updated.
  runtime.catch(() => {
    runtime = undefined;
  });
  return runtime;
}

/** The bundle, once a load has finished; undefined before. */
export function loadedControlsRuntime(): Record<string, unknown> | undefined {
  return loaded;
}
