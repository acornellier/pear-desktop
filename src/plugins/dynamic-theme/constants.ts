// IPC channels, kept apart from backend.ts so the renderer doesn't import Electron.
export const IS_DARK = 'dynamic-theme:is-dark';
export const DARK_CHANGED = 'dynamic-theme:dark-changed';
