// Meta credentials stay on the server. App/config IDs come from the attempt.
let loading;
let initializedApp;
const scriptId = 'bellbee-meta-sdk';
const log = (message, details = {}) => console.info(`[Bellbee Meta] ${message}`, details);
const warn = (message, details = {}) => console.warn(`[Bellbee Meta] ${message}`, details);
const allowedOrigins = new Set(['https://www.facebook.com', 'https://web.facebook.com', 'https://facebook.com', 'https://m.facebook.com']);

export function prepareMetaSdk(appId) {
  log('Preparing SDK', { origin: window.location.origin, secureContext: window.isSecureContext, sdkPresent: Boolean(window.FB?.login) });
  if (!appId) return Promise.reject(new Error('Meta app ID is missing.'));
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      if (window.FB?.init && window.FB?.login) { resolve(window.FB); return; }
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://connect.facebook.net/en_US/sdk.js';
      script.async = true;
      script.defer = true;
      script.crossOrigin = 'anonymous';
      const previousInit = window.fbAsyncInit;
      let settled = false;
      const timeout = window.setTimeout(fail, 20000);
      function restore() {
        window.clearTimeout(timeout);
        if (window.fbAsyncInit === sdkReady) window.fbAsyncInit = previousInit;
      }
      function fail() {
        if (settled) return;
        settled = true;
        restore();
        script.remove();
        warn('SDK load failed or timed out');
        reject(new Error('Meta SDK could not load. Check your connection, browser extensions and Facebook script restrictions.'));
      }
      function ready() {
        if (settled || !window.FB?.init || !window.FB?.login) return;
        settled = true;
        restore();
        resolve(window.FB);
      }
      function sdkReady() {
        try { if (typeof previousInit === 'function') previousInit(); }
        finally { ready(); }
      }
      window.fbAsyncInit = sdkReady;
      script.onload = ready;
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch(error => { loading = null; throw error; });
  }
  return loading.then(FB => {
    if (initializedApp !== String(appId)) {
      const version = process.env.REACT_APP_META_GRAPH_API_VERSION;
      if (!/^v\d+\.\d+$/.test(version || '')) throw new Error('Set the Meta Graph API version configured for your app.');
      log('Initializing SDK', { appId: String(appId), version });
      try {
        FB.init({ appId: String(appId), version, autoLogAppEvents: true, xfbml: true });
      } catch (error) {
        warn('FB.init threw an error', { name: error?.name || 'Error' });
        throw error;
      }
      initializedApp = String(appId);
    }
    log('SDK ready', { appId: String(appId), loginAvailable: typeof FB.login === 'function' });
    return FB;
  });
}

// Invoke directly inside the user's click handler: never await before FB.login.
// The SDK returns no reliable popup handle. A slow callback is not proof of a blocked popup.
export function launchEmbeddedSignup(FB, configId, onCode, onCancel, onWaiting = () => {}) {
  log('Launch helper entered', { origin: window.location.origin, secureContext: window.isSecureContext, userActivation: navigator.userActivation?.isActive ?? null, configId: String(configId || ''), sdkInitialized: Boolean(initializedApp) });
  if (!FB?.login) throw new Error('Meta SDK is not ready.');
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