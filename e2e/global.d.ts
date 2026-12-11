import type { App } from '../src/app';

declare global {
  interface Window {
    /** Debug / e2e hook set in ui/App.tsx. */
    simplecad: App;
  }
}
