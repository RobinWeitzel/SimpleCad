// Lazy loader for the manifold-3d geometry kernel (WebAssembly).
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';

export type Kernel = Awaited<ReturnType<typeof Module>>;

let pending: Promise<Kernel> | null = null;

/** Load and initialise the kernel once; later calls share the same promise. */
export function loadKernel(): Promise<Kernel> {
  if (!pending) {
    const inBrowser = typeof window !== 'undefined';
    pending = Module(inBrowser ? { locateFile: () => wasmUrl } : undefined).then((m) => {
      m.setup();
      return m;
    });
  }
  return pending;
}
