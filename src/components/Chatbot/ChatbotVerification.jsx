import { useEffect, useRef, useState } from "react";

/* ==========================================
   CLOUDFLARE SCRIPT CONFIGURATION
   ========================================== */

const SCRIPT_URL = String(
  process.env.REACT_APP_TURNSTILE_SCRIPT_URL || "",
).trim();

let scriptPromise = null;

/* ==========================================
   LOAD SCRIPT ONLY ONCE
   ========================================== */

function loadTurnstile() {
  if (window.turnstile?.render) {
    return Promise.resolve(window.turnstile);
  }

  if (scriptPromise) {
    return scriptPromise;
  }

  if (!SCRIPT_URL) {
    return Promise.reject(
      new Error("Security verification is not configured."),
    );
  }

  let parsed;

  try {
    parsed = new URL(SCRIPT_URL);

    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      parsed.searchParams.get("render") !== "explicit"
    ) {
      throw new Error("Invalid verification script configuration.");
    }
  } catch (error) {
    return Promise.reject(error);
  }

  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");

    let settled = false;
    let timeout;

    const finish = (error, instance) => {
      if (settled) return;

      settled = true;

      clearTimeout(timeout);

      script.onload = null;
      script.onerror = null;

      if (error) {
        script.remove();
        reject(error);
      } else {
        resolve(instance);
      }
    };

    script.src = parsed.href;

    script.async = true;
    script.defer = true;

    script.onload = () => {
      const instance = window.turnstile;

      if (!instance?.render) {
        finish(new Error("Security verification could not initialize."));

        return;
      }

      if (typeof instance.ready === "function") {
        instance.ready(() => finish(null, instance));
      } else {
        finish(null, instance);
      }
    };

    script.onerror = () =>
      finish(
        new Error(
          "Security verification could not load. Check your connection.",
        ),
      );

    timeout = setTimeout(
      () => finish(new Error("Security verification timed out.")),
      20000,
    );

    document.head.appendChild(script);
  }).catch((error) => {
    scriptPromise = null;
    throw error;
  });

  return scriptPromise;
}

/* ==========================================
   TURNSTILE COMPONENT
   ========================================== */

export default function ChatbotVerification({
  siteKey,
  onToken,
  locked = false,
}) {
  const containerRef = useRef(null),
    callback = useRef(onToken);
  callback.current = onToken;
  const [status, setStatus] = useState("loading"),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true,
      widget = null,
      instance,
      timer,
      automaticRetries = 0;
    const clear = () => clearTimeout(timer);
    const waiting = () => {
      clear();
      if (!live) return;
      setStatus("waiting");
      timer = setTimeout(
        () => fail("Security verification timed out. Please retry."),
        30000,
      );
    };
    function fail(message) {
      if (!live) return;
      clear();
      callback.current("");
      setError(message);
      setStatus("error");
    }
    function resetOnce(message) {
      if (!live) return;
      clear();
      callback.current("");
      if (automaticRetries < 1 && instance && widget !== null) {
        automaticRetries++;
        setError("");
        waiting();
        try {
          instance.reset(widget);
        } catch {
          fail(message);
        }
      } else fail(message);
    }
    callback.current("");
    setError("");
    setStatus("loading");
    loadTurnstile()
      .then((t) => {
        if (!live || !containerRef.current) return;
        instance = t;
        waiting();
        widget = t.render(containerRef.current, {
          sitekey: siteKey,
          theme: "light",
          size: "flexible",
          retry: "never",
          "refresh-expired": "manual",
          "refresh-timeout": "manual",
          callback: (token) => {
            if (live) {
              clear();
              setError("");
              setStatus("verified");
              callback.current(token);
            }
          },
          "expired-callback": () =>
            resetOnce("Verification expired. Please retry."),
          "error-callback": () => {
            fail("Verification failed. Please retry.");
            return true;
          },
          "timeout-callback": () =>
            resetOnce("Security verification timed out. Please retry."),
        });
        if (widget == null)
          fail("Verification could not initialize. Please retry.");
      })
      .catch((e) => fail(e.message || "Security verification could not load."));
    return () => {
      live = false;
      clear();
      if (instance && widget !== null)
        try {
          instance.remove(widget);
        } catch {
          /* already removed */
        }
    };
  }, [siteKey, attempt]);
  return (
    <div className="chatbot-verification-box">
      <div ref={containerRef} />
      <div
        role={status === "error" ? "alert" : "status"}
        className={
          status === "error"
            ? "chatbot-field-error"
            : "chatbot-verification-status"
        }
      >
        {status === "loading"
          ? "Loading security verification…"
          : status === "waiting"
            ? "Complete the security check to continue."
            : status === "verified"
              ? "Security verification completed."
              : error}
      </div>
      {status === "error" && (
        <button
          disabled={locked}
          type="button"
          className="chatbot-retry"
          onClick={() => setAttempt((x) => x + 1)}
        >
          Retry verification
        </button>
      )}
    </div>
  );
}
