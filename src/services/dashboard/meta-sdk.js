// Meta credentials stay on the server. App/config IDs come from the attempt.
let loading;
let initializedApp;
const scriptId = 'bellbee-meta-sdk';
const log = (message, details = {}) => console.info(`[Bellbee Meta] ${message}`, details);
const warn = (message, details = {}) => console.warn(`[Bellbee Meta] ${message}`, details);
const allowedOrigins = new Set(['https://www.facebook.com', 'https://web.facebook.com', 'https://facebook.com', 'https://m.facebook.com']);

// sdk.js initially exposes a queueing facade. Its functions are not proof that
// the actual login implementation has loaded. fbAsyncInit is the readiness hook.
function isBootstrapFacade(FB) {
  if (!FB || typeof FB.init !== 'function' || typeof FB.login !== 'function') return true;
  // Compatibility guard for a script already present on the page. The current
  // Meta bootstrap buffers init options and login calls in __buffer.
  if (!FB.__buffer) return false;
  try {
    const initSource = Function.prototype.toString.call(FB.init);
    const loginSource = Function.prototype.toString.call(FB.login);
    return /__buffer\s*\.\s*opts/.test(initSource) || /__buffer\s*\.\s*calls/.test(loginSource);
  } catch { return true; }
}

function sdkUsable() {
  return !isBootstrapFacade(window.FB);
}

export function prepareMetaSdk(appId) {
  log('Preparing SDK', { origin: window.location.origin, secureContext: window.isSecureContext, sdkPresent: Boolean(window.FB?.login), bootstrapFacade: Boolean(window.FB && isBootstrapFacade(window.FB)) });
  if (!appId) return Promise.reject(new Error('Meta app ID is missing.'));
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const existing = Array.from(document.scripts).find(node =>
        /^https:\/\/connect\.facebook\.net\/[^/]+\/sdk\.js(?:[?#]|$)/.test(node.src || '')
      );
      // A fully initialized SDK from an existing script can be reused.
      if (sdkUsable()) { resolve(window.FB); return; }
      const script = existing || document.createElement('script');
      const previousInit = window.fbAsyncInit;
      let settled = false;
      let callbackSeen = false;
      let timeout;
      let interval;
      function cleanup() {
        window.clearTimeout(timeout);
        window.clearInterval(interval);
        script.removeEventListener('error', fail);
        script.removeEventListener('load', bootstrapLoaded);
        if (window.fbAsyncInit === sdkReady) window.fbAsyncInit = previousInit;
      }
      function fail() {
        if (settled) return;
        settled = true;
        cleanup();
        // Do not reinject over an existing FB facade: Meta's loader skips an
        // existing namespace. A full page reload is safer after partial load.
        if (!existing && !window.FB) script.remove();
        warn('SDK runtime failed or timed out', { bootstrapFacade: Boolean(window.FB && isBootstrapFacade(window.FB)) });
        reject(new Error('Meta SDK runtime did not finish loading. Reload the page and check the Facebook bundle request or browser restrictions.'));
      }
      function ready() {
        if (settled || !sdkUsable()) return;
        // For a newly injected SDK, wait for the official readiness callback.
        // An existing script may have fired that callback before this helper ran.
        if (!callbackSeen && !existing) return;
        settled = true;
        cleanup();
        log('Full SDK runtime ready', { fbAsyncInitReceived: callbackSeen });
        resolve(window.FB);
      }
      function sdkReady() {
        callbackSeen = true;
        log('fbAsyncInit received');
        try { if (typeof previousInit === 'function') previousInit(); }
        finally { ready(); }
      }
      function bootstrapLoaded() {
        // The outer script loads another bundle asynchronously; do not resolve here.
        log('SDK bootstrap script loaded', { bootstrapFacade: Boolean(window.FB && isBootstrapFacade(window.FB)) });
      }
      window.fbAsyncInit = sdkReady;
      script.addEventListener('error', fail);
      script.addEventListener('load', bootstrapLoaded);
      timeout = window.setTimeout(fail, 30000);
      interval = window.setInterval(ready, 100);
      if (!existing) {
        script.id = scriptId;
        script.src = 'https://connect.facebook.net/en_US/sdk.js';
        script.async = true;
        script.defer = true;
        script.crossOrigin = 'anonymous';
        document.head.appendChild(script);
      }
    }).catch(error => { loading = null; throw error; });
  }
  return loading.then(() => {
    if (!sdkUsable()) throw new Error('Meta SDK runtime is not ready. Reload and try again.');
    const FB = window.FB;
    if (initializedApp !== String(appId)) {
      const version = process.env.REACT_APP_META_GRAPH_API_VERSION;
      if (!/^v\d+\.\d+$/.test(version || '')) throw new Error('Set the Meta Graph API version configured for your app.');
      log('Initializing SDK', { appId: String(appId), version });
      FB.init({ appId: String(appId), version, autoLogAppEvents: true, xfbml: true });
      initializedApp = String(appId);
    }
    log('SDK ready', { appId: String(appId), loginAvailable: true, bootstrapFacade: false });
    return FB;
  });
}

// Invoke directly inside the user's click handler: never await before FB.login.
// The SDK returns no reliable popup handle. A slow callback is not proof of a blocked popup.
export function launchEmbeddedSignup(FB, configId, onCode, onCancel, onWaiting = () => {}) {
  log('Launch helper entered', { origin: window.location.origin, secureContext: window.isSecureContext, userActivation: navigator.userActivation?.isActive ?? null, configId: String(configId || ''), sdkInitialized: Boolean(initializedApp) });
  // Use the current SDK, never a captured bootstrap reference.
  if (!sdkUsable()) throw new Error('Meta SDK runtime is not ready. Reload and try again.');
  FB = window.FB;
  if (!initializedApp) throw new Error('Meta SDK has not been initialized.');
  if (!configId) throw new Error('Meta signup config ID is missing.');
  let closed = false;
  let code = '';
  let hints = {};
  let finishEvent = false;
  let hintTimer;
  let waitingTimer;
  const cleanup = () => {
    closed = true;
    window.clearTimeout(hintTimer);
    window.clearTimeout(waitingTimer);
    window.removeEventListener('message', onMessage);
    code = '';
    hints = {};
  };
  const finish = () => {
    if (closed || !code) return;
    const payload = { code, ...hints };
    cleanup();
    onCode(payload);
  };
  const cancel = reason => {
    if (closed) return;
    cleanup();
    onCancel(reason);
  };
  function onMessage(event) {
    if (closed || !allowedOrigins.has(event.origin)) return;
    let payload;
    try { payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
    if (payload?.type !== 'WA_EMBEDDED_SIGNUP') return;
    const eventName = String(payload.event || '');
    log('Embedded Signup event received', { event: ['CANCEL', 'ERROR'].includes(eventName) ? eventName : eventName.startsWith('FINISH') ? 'FINISH' : 'OTHER' });
    if (payload.event === 'CANCEL') {
      if (!code) cancel('Meta setup was cancelled before authorization completed.');
      return;
    }
    if (payload.event === 'ERROR') {
      if (!code) cancel('Meta reported a signup error. Check your Meta app settings and try again.');
      return;
    }
    if (String(payload.event).startsWith('FINISH')) {
      finishEvent = true;
      hints = { account_hint: payload.data?.waba_id, endpoint_hint: payload.data?.phone_number_id };
      if (code) finish();
    }
  }
  window.addEventListener('message', onMessage);
  waitingTimer = window.setTimeout(() => {
    if (!closed && !code) {
      warn('No authorization callback after 15 seconds (popup state unknown)');
      onWaiting('No authorization response yet. If Facebook is open, continue there. Otherwise verify the allowed domain and login configuration in Meta, then cancel setup before retrying.');
    }
  }, 15000);
  try {
    log('META LOGIN TRIGGERED', { userActivation: navigator.userActivation?.isActive ?? null });
    FB.login(response => {
      log('FB.login callback received', { hasCode: Boolean(response?.authResponse?.code), hasAuthResponse: Boolean(response?.authResponse) });
      if (closed || code) return;
      code = response?.authResponse?.code || '';
      if (!code) {
        cancel('Facebook did not return an authorization code. The popup may have been closed, blocked or denied. Check browser and Meta app settings.');
        return;
      }
      window.clearTimeout(waitingTimer);
      if (finishEvent) finish();
      else hintTimer = window.setTimeout(finish, 3000); // optional asset hints can arrive after the OAuth callback
    }, {
      config_id: String(configId),
      response_type: 'code',
      override_default_response_type: true,
      // Standard Embedded Signup v4: products are selected in the Meta configuration.
      // Feature Type None; no coexistence-only selector.
      extras: { setup: {} },
    });
    log('FB.login returned (popup opening not confirmed)');
  } catch (error) {
    warn('FB.login threw an error', { name: error?.name || 'Error' });
    cleanup();
    throw error;
  }
  return cleanup;
}