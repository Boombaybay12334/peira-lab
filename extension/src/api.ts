/** Chrome and Firefox share one promise-based surface. */
export const api: typeof chrome = (globalThis as any).browser ?? (globalThis as any).chrome;
