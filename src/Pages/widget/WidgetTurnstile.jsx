import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';

/* ==========================================
   CLOUDFLARE SCRIPT CONFIGURATION
   ========================================== */

const SCRIPT_URL = String(
  process.env.REACT_APP_TURNSTILE_SCRIPT_URL || ''
).trim();

let scriptPromise = null;

/* ==========================================
   LOAD SCRIPT ONLY ONCE
   ========================================== */

function loadTurnstile() {
  if (window.turnstile?.render) {
    return Promise.resolve(
      window.turnstile
    );
  }

  if (scriptPromise) {
    return scriptPromise;
  }

  if (!SCRIPT_URL) {
    return Promise.reject(
      new Error(
        'Security verification is not configured.'
      )
    );
  }

  let parsed;

  try {
    parsed = new URL(SCRIPT_URL);

    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.searchParams.get('render') !==
        'explicit'
    ) {
      throw new Error(
        'Invalid verification script configuration.'
      );
    }
  } catch (error) {
    return Promise.reject(error);
  }

  scriptPromise = new Promise(
    (resolve, reject) => {
      const script =
        document.createElement('script');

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
        const instance =
          window.turnstile;

        if (!instance?.render) {
          finish(
            new Error(
              'Security verification could not initialize.'
            )
          );

          return;
        }

        if (
          typeof instance.ready === 'function'
        ) {
          instance.ready(() =>
            finish(null, instance)
          );
        } else {
          finish(null, instance);
        }
      };

      script.onerror = () =>
        finish(
          new Error(
            'Security verification could not load. Check your connection.'
          )
        );

      timeout = setTimeout(
        () =>
          finish(
            new Error(
              'Security verification timed out.'
            )
          ),
        20000
      );

      document.head.appendChild(script);
    }
  ).catch(error => {
    scriptPromise = null;
    throw error;
  });

  return scriptPromise;
}

/* ==========================================
   TURNSTILE COMPONENT
   ========================================== */

export default function WidgetTurnstile({
  siteKey,
  parentOrigin,
}) {
  const containerRef =
    useRef(null);

  const [status, setStatus] =
    useState('loading');

  const [error, setError] =
    useState('');

  const [attempt, setAttempt] =
    useState(0);

  useEffect(() => {
    let active = true;

    let widgetId = null;

    let instance = null;

    let submitted = false;

    setStatus('loading');
    setError('');

    const fail = message => {
      if (!active) return;

      setStatus('failed');
      setError(message);
    };

    if (
      !siteKey ||
      typeof parentOrigin !== 'string' ||
      !/^https?:\/\//i.test(parentOrigin)
    ) {
      fail(
        'Security verification configuration is unavailable.'
      );

      return undefined;
    }

    loadTurnstile()

      .then(turnstile => {
        if (
          !active ||
          !containerRef.current
        ) {
          return;
        }

        instance = turnstile;

        setStatus('verifying');

        widgetId = turnstile.render(
          containerRef.current,
          {
            sitekey: siteKey,

            theme: 'light',

            size: 'flexible',

            retry: 'never',

            callback: token => {
              if (
                !active ||
                submitted ||
                typeof token !== 'string' ||
                !token
              ) {
                return;
              }

              submitted = true;

              setStatus('submitted');

              /*
               * Send the single-use token only
               * to the verified parent origin.
               * The loader creates the session.
               */

              window.parent.postMessage(
                {
                  type: 'bellbee:turnstile',
                  token,
                },
                parentOrigin
              );
            },

            'error-callback': () => {
              fail(
                'Verification failed. Please try again.'
              );

              return true;
            },

            'expired-callback': () => {
              fail(
                'Verification expired. Please verify again.'
              );
            },

            'timeout-callback': () => {
              fail(
                'Verification timed out. Please try again.'
              );
            },

            'unsupported-callback': () => {
              fail(
                'This browser does not support verification.'
              );
            },
          }
        );
      })

      .catch(error => {
        fail(error.message);
      });

    return () => {
      active = false;

      if (
        instance &&
        widgetId !== null
      ) {
        instance.remove(widgetId);
      }
    };

  }, [
    siteKey,
    parentOrigin,
    attempt,
  ]);

  return (
    <section
      className="bw-verification"
      aria-label="Security verification"
    >
      <ShieldCheck size={29} />

      <h2>Security verification</h2>

      <p>
        Please verify that you are human
        before starting the conversation.
      </p>

      <div
        className="bw-turnstile-container"
        ref={containerRef}
      />

      {status === 'loading' && (
        <small role="status">
          Loading verification…
        </small>
      )}

      {status === 'submitted' && (
        <small role="status">
          Verification submitted.
          Connecting to chat…
        </small>
      )}

      {error && (
        <small
          className="bw-verification-error"
          role="alert"
        >
          {error}
        </small>
      )}

      {status === 'failed' && (
        <button
          type="button"
          className="bw-verification-retry"
          onClick={() =>
            setAttempt(value => value + 1)
          }
        >
          <RefreshCw size={14} />
          Try again
        </button>
      )}
    </section>
  );
}