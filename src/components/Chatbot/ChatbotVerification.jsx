import {
  useEffect,
  useRef,
  useState,
} from 'react';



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

export default function ChatbotVerification({siteKey,onToken}) {
 const containerRef=useRef(null),callback=useRef(onToken);callback.current=onToken;
 const [error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let live=true,widget=null,instance;callback.current('');setError('');loadTurnstile().then(t=>{if(!live||!containerRef.current)return;instance=t;widget=t.render(containerRef.current,{sitekey:siteKey,theme:'light',size:'flexible',callback:token=>{if(live)callback.current(token);},'expired-callback':()=>{if(live){callback.current('');setError('Verification expired. Please retry.');}},'error-callback':()=>{if(live){callback.current('');setError('Verification failed. Please retry.');}return true;},'timeout-callback':()=>{if(live){callback.current('');setError('Verification timed out. Please retry.');}}});}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;if(instance&&widget!==null)instance.remove(widget);};},[siteKey,attempt]);
 return <div><div ref={containerRef}/>{error&&<div role="alert" className="chatbot-field-error">{error} <button type="button" onClick={()=>setAttempt(x=>x+1)}>Retry verification</button></div>}</div>;
}
