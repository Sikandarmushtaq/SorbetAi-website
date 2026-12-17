// Meta credentials stay on the server. App/config IDs come from the attempt.
let loading;
let initializedApp;
const scriptId = "bellbee-meta-sdk";
const log = (message, details = {}) =>
  console.info(`[Bellbee Meta] ${message}`, details);
const warn = (message, details = {}) =>
  console.warn(`[Bellbee Meta] ${message}`, details);
// Accept only HTTPS origins belonging to Facebook, including its OAuth and
// Business subdomains. A string like evilfacebook.com is not accepted.
function isMetaOrigin(origin) {
  try {
    const url = new URL(origin);
    return (
      url.protocol === "https:" &&
      !url.port &&
      (url.hostname === "facebook.com" ||
        url.hostname.endsWith(".facebook.com"))
    );
  } catch {
    return false;
  }
}

// Never dump provider payloads. Only emit known statuses, bounded numeric error
// codes, and presence flags; strings such as error_message can contain PII.
function safeEnum(value) {
  return typeof value === "string" && /^[A-Z_]{1,80}$/.test(value)
    ? value
    : null;
}
function safeErrorCode(value) {
  return /^(?:[0-9]{1,12})$/.test(String(value ?? "")) ? String(value) : null;
}
function callbackDiagnostics(response) {
  const status = ["connected", "not_authorized", "unknown"].includes(
    response?.status,
  )
    ? response.status
    : null;
  return {
    status,
    hasAuthResponse: Boolean(response?.authResponse),
    hasCode:
      typeof response?.authResponse?.code === "string" &&
      Boolean(response.authResponse.code),
    hasTopLevelCode:
      typeof response?.code === "string" && Boolean(response.code),
    hasAccessToken: Boolean(response?.authResponse?.accessToken),
    hasError: Boolean(
      response?.error ||
      response?.error_code ||
      response?.error_message ||
      response?.error_reason,
    ),
    errorCode: safeErrorCode(response?.error?.code ?? response?.error_code),
    errorSubcode: safeErrorCode(
      response?.error?.error_subcode ?? response?.error_subcode,
    ),
    hasErrorDescription: Boolean(
      response?.error?.message ||
      response?.error_description ||
      response?.error_message,
    ),
  };
}

// sdk.js initially exposes a queueing facade. Its functions are not proof that
// the actual login implementation has loaded. fbAsyncInit is the readiness hook.
function isBootstrapFacade(FB) {
  if (!FB || typeof FB.init !== "function" || typeof FB.login !== "function")
    return true;
  // Compatibility guard for a script already present on the page. The current
  // Meta bootstrap buffers init options and login calls in __buffer.
  if (!FB.__buffer) return false;
  try {
    const initSource = Function.prototype.toString.call(FB.init);
    const loginSource = Function.prototype.toString.call(FB.login);
    return (
      /__buffer\s*\.\s*opts/.test(initSource) ||
      /__buffer\s*\.\s*calls/.test(loginSource)
    );
  } catch {
    return true;
  }
}

function sdkUsable() {
  return !isBootstrapFacade(window.FB);
}

export function prepareMetaSdk(appId) {
  log("Preparing SDK", {
    origin: window.location.origin,
    secureContext: window.isSecureContext,
    sdkPresent: Boolean(window.FB?.login),
    bootstrapFacade: Boolean(window.FB && isBootstrapFacade(window.FB)),
  });
  if (!appId) return Promise.reject(new Error("Meta app ID is missing."));
  const sdkUrl = process.env.REACT_APP_META_SDK_URL;
  if (!/^https:\/\/connect\.facebook\.net\/[^/]+\/sdk\.js$/.test(sdkUrl || ""))
    return Promise.reject(new Error("Set REACT_APP_META_SDK_URL to the official Meta SDK URL."));
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const existing = Array.from(document.scripts).find((node) =>
        /^https:\/\/connect\.facebook\.net\/[^/]+\/sdk\.js(?:[?#]|$)/.test(
          node.src || "",
        ),
      );
      // A fully initialized SDK from an existing script can be reused.
      if (sdkUsable()) {
        resolve(window.FB);
        return;
      }
      const script = existing || document.createElement("script");
      const previousInit = window.fbAsyncInit;
      let settled = false;
      let callbackSeen = false;
      let timeout;
      let interval;
      function cleanup() {
        window.clearTimeout(timeout);
        window.clearInterval(interval);
        script.removeEventListener("error", fail);
        script.removeEventListener("load", bootstrapLoaded);
        if (window.fbAsyncInit === sdkReady) window.fbAsyncInit = previousInit;
      }
      function fail() {
        if (settled) return;
        settled = true;
        cleanup();
        // Do not reinject over an existing FB facade: Meta's loader skips an
        // existing namespace. A full page reload is safer after partial load.
        if (!existing && !window.FB) script.remove();
        warn("SDK runtime failed or timed out", {
          bootstrapFacade: Boolean(window.FB && isBootstrapFacade(window.FB)),
        });
        reject(
          new Error(
            "Meta SDK runtime did not finish loading. Reload the page and check the Facebook bundle request or browser restrictions.",
          ),
        );
      }
      function ready() {
        if (settled || !sdkUsable()) return;
        // For a newly injected SDK, wait for the official readiness callback.
        // An existing script may have fired that callback before this helper ran.
        if (!callbackSeen && !existing) return;
        settled = true;
        cleanup();
        log("Full SDK runtime ready", { fbAsyncInitReceived: callbackSeen });
        resolve(window.FB);
      }
      function sdkReady() {
        callbackSeen = true;
        log("fbAsyncInit received");
        try {
          if (typeof previousInit === "function") previousInit();
        } finally {
          ready();
        }
      }
      function bootstrapLoaded() {
        // The outer script loads another bundle asynchronously; do not resolve here.
        log("SDK bootstrap script loaded", {
          bootstrapFacade: Boolean(window.FB && isBootstrapFacade(window.FB)),
        });
      }
      window.fbAsyncInit = sdkReady;
      script.addEventListener("error", fail);
      script.addEventListener("load", bootstrapLoaded);
      timeout = window.setTimeout(fail, 30000);
      interval = window.setInterval(ready, 100);
      if (!existing) {
        script.id = scriptId;
        script.src = sdkUrl;
        script.async = true;
        script.defer = true;
        script.crossOrigin = "anonymous";
        document.head.appendChild(script);
      }
    }).catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading.then(() => {
    if (!sdkUsable())
      throw new Error("Meta SDK runtime is not ready. Reload and try again.");
    const FB = window.FB;
    if (initializedApp !== String(appId)) {
      const version = process.env.REACT_APP_META_GRAPH_API_VERSION;
      if (!/^v\d+\.\d+$/.test(version || ""))
        throw new Error(
          "Set the Meta Graph API version configured for your app.",
        );
      log("Initializing SDK", { appId: String(appId), version });
      FB.init({
        appId: String(appId),
        version,
        autoLogAppEvents: true,
        xfbml: true,
      });
      initializedApp = String(appId);
    }
    log("SDK ready", {
      appId: String(appId),
      loginAvailable: true,
      bootstrapFacade: false,
    });
    return FB;
  });
}

// Invoke directly inside the user's click handler: never await before FB.login.
// The SDK returns no reliable popup handle. A slow callback is not proof of a blocked popup.
export function launchEmbeddedSignup(
  FB,
  configId,
  onCode,
  onCancel,
  onWaiting = () => {},
) {
  log("Launch helper entered", {
    origin: window.location.origin,
    secureContext: window.isSecureContext,
    userActivation: navigator.userActivation?.isActive ?? null,
    configId: String(configId || ""),
    sdkInitialized: Boolean(initializedApp),
  });
  // Use the current SDK, never a captured bootstrap reference.
  if (!sdkUsable())
    throw new Error("Meta SDK runtime is not ready. Reload and try again.");
  FB = window.FB;
  if (!initializedApp) throw new Error("Meta SDK has not been initialized.");
  if (!configId) throw new Error("Meta signup config ID is missing.");
  let closed = false;
  let code = "";
  let hints = {};
  let finishEvent = false;
  let lastEvent = null;
  let callbackFailed = false;
  let failureTimer;
  let hintTimer;
  let waitingTimer;
  const cleanup = () => {
    closed = true;
    window.clearTimeout(hintTimer);
    window.clearTimeout(waitingTimer);
    window.clearTimeout(failureTimer);
    window.removeEventListener("message", onMessage);
    code = "";
    hints = {};
  };
  const finish = () => {
    if (closed || !code) return;
    const payload = { code, ...hints };
    cleanup();
    onCode(payload);
  };
  const cancel = (reason) => {
    if (closed) return;
    cleanup();
    onCancel(reason);
  };
  function failWithoutCode() {
    if (closed || code) return;
    if (lastEvent === "FINISH" || lastEvent?.startsWith("FINISH_")) {
      cancel(
        "Meta reported signup completion but no authorization code was returned. Click Finish on the final Meta screen rather than closing the popup, then start a fresh setup if needed.",
      );
    } else if (lastEvent === "CANCEL") {
      cancel(
        "Meta reported that signup was cancelled. Start a fresh setup when ready.",
      );
    } else if (lastEvent === "ERROR") {
      cancel(
        "Meta reported a signup error and did not return an authorization code. Check the sanitized Console diagnostics.",
      );
    } else {
      cancel(
        "Facebook did not return an authorization code. No signup outcome was confirmed. Check Console diagnostics and whether the popup was visible.",
      );
    }
  }
  function onMessage(event) {
    if (closed || !isMetaOrigin(event.origin)) return;
    let payload;
    try {
      payload =
        typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    } catch {
      return;
    }
    if (payload?.type !== "WA_EMBEDDED_SIGNUP") return;
    const eventName = safeEnum(payload.event) || "OTHER";
    lastEvent = eventName;
    log("Embedded Signup event received", {
      origin: event.origin,
      event: eventName,
      currentStep: safeEnum(payload.data?.current_step),
      errorCode: safeErrorCode(payload.data?.error_code),
      hasErrorMessage: Boolean(payload.data?.error_message),
      hasSessionId: Boolean(payload.data?.session_id),
      hasWabaId: Boolean(payload.data?.waba_id),
      hasPhoneNumberId: Boolean(payload.data?.phone_number_id),
    });
    if (eventName === "CANCEL" || eventName === "ERROR") {
      // The OAuth callback and session event are independent. In particular an
      // ERROR can be reported by a user without proving the OAuth flow ended.
      // Do not release the backend reservation before the callback on that basis.
      if (!code && callbackFailed) failWithoutCode();
      else if (!code)
        onWaiting(
          eventName === "CANCEL"
            ? "Meta reported cancellation. Waiting for the authorization callback; cancel setup if it does not return."
            : "Meta reported a signup error. Review the Meta window and Console diagnostics.",
        );
      return;
    }
    if (eventName === "FINISH" || eventName.startsWith("FINISH_")) {
      finishEvent = true;
      hints = {
        account_hint: payload.data?.waba_id,
        endpoint_hint: payload.data?.phone_number_id,
      };
      if (code) finish();
      else if (callbackFailed) failWithoutCode();
    }
  }
  window.addEventListener("message", onMessage);
  waitingTimer = window.setTimeout(() => {
    if (!closed && !code) {
      warn("No authorization callback after 15 seconds (popup state unknown)");
      onWaiting(
        "No authorization response yet. If Facebook is open, continue there. Otherwise verify the allowed domain and login configuration in Meta, then cancel setup before retrying.",
      );
    }
  }, 15000);
  try {
    log("META LOGIN TRIGGERED", {
      userActivation: navigator.userActivation?.isActive ?? null,
      appId: initializedApp,
      configId: String(configId),
      responseType: "code",
      overrideDefaultResponseType: true,
      extrasMode: "standard V4 setup",
    });
    FB.login(
      (response) => {
        if (closed || code || callbackFailed) return;
        log("FB.login callback received", {
          ...callbackDiagnostics(response),
          lastSessionEvent: lastEvent,
        });
        window.clearTimeout(waitingTimer);
        code =
          typeof response?.authResponse?.code === "string"
            ? response.authResponse.code
            : "";
        if (!code) {
          callbackFailed = true;
          // Briefly allow an independently delivered FINISH/CANCEL/ERROR event
          // to arrive before categorizing the missing-code callback.
          if (lastEvent) failWithoutCode();
          else failureTimer = window.setTimeout(failWithoutCode, 1200);
          return;
        }
        if (finishEvent) finish();
        else hintTimer = window.setTimeout(finish, 500); // optional hints; submit promptly before code expiry
      },
      {
        config_id: String(configId),
        response_type: "code",
        override_default_response_type: true,
        // Standard Embedded Signup v4: products are selected in the Meta configuration.
        // Feature Type None; no coexistence-only selector.
        extras: { setup: {} },
      },
    );
    log("FB.login returned (popup opening not confirmed)");
  } catch (error) {
    warn("FB.login threw an error", { name: error?.name || "Error" });
    cleanup();
    throw error;
  }
  return cleanup;
}