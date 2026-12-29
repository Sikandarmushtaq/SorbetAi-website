// Keep the OAuth completion code in memory only; remove it from the browser
// address before routing, analytics or subsequent navigation.
let pending = null;
if (typeof window !== 'undefined' && window.location.pathname === '/advertising/onboarding') {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  pending = { attemptId: fragment.get('attempt_id'), code: fragment.get('completion_code'), result: query.get('result') };
  window.history.replaceState(window.history.state, '', window.location.pathname);
}
export function takeAdvertisingReturn() {
  const value = pending;
  pending = null;
  return value;
}
