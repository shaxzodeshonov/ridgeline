/**
 * Counts starts, crash places, finishes and restarts with Vercel Web Analytics. Off unless the build
 * has VITE_ANALYTICS=1, because it must be switched on in the Vercel project first. No names, no cookies.
 */
type Send = (kind: 'event', data: { name: string; data: Record<string, number | string> }) => void;
declare global {
  interface Window { va?: Send; vaq?: unknown[] }
}
const enabled = import.meta.env.VITE_ANALYTICS === '1';

export function startAnalytics(): void {
  if (!enabled) return;
  window.va = (...args) => { (window.vaq ??= []).push(args); };
  const script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.defer = true;
  document.head.append(script);
}

export function track(name: 'start' | 'crash' | 'finish' | 'restart', data: Record<string, number | string> = {}): void {
  if (enabled) window.va?.('event', { name, data });
}
