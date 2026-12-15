import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import {
  CONTACT_FIELDS,
  EMPTY_CONTACT,
  normalizePrechat,
  validateContact,
  contactErrorsFromApi,
} from "../../utils/widgetPrechat";
import ChatbotVerification from "./ChatbotVerification";

export default function ChatbotForm({
  onStartChat,
  config,
  error,
  connectionError,
  onRetryConfig,
  onNotice,
}) {
  const [values, setValues] = useState({ ...EMPTY_CONTACT });
  const [errors, setErrors] = useState({});
  const [starting, setStarting] = useState(false);
  const [verification, setVerification] = useState(null);
  const [challenge, setChallenge] = useState(0);
  const [dial, setDial] = useState("");
  const lock = useRef(false);
  const modes = normalizePrechat(config.widget.prechat_fields, "required");
  const siteKey = config.turnstile_site_key || "";
  const token = verification?.key === siteKey ? verification.token : "";
  useEffect(() => {
    setVerification(null);
  }, [siteKey]);
  function change(key, value) {
    setValues((old) => ({ ...old, [key]: value }));
    setErrors((old) => ({ ...old, [key]: "", general: "" }));
  }
  async function submit(e) {
    e.preventDefault();
    if (lock.current) return;
    const phone = values.phone.trim();
    // Do not add a prefix twice. Leave custom international numbers unchanged.
    const normalizedPhone =
      phone && dial && !/^(\+|00)/.test(phone)
        ? `${dial}${phone.replace(/^0+(?=\d)/, "")}`
        : phone;
    const result = validateContact(
      { ...values, phone: normalizedPhone },
      modes,
    );
    setErrors(result.errors);
    if (!result.valid) return;
    if (connectionError) {
      setErrors({
        general: "Reconnect to the chat service before continuing.",
      });
      return;
    }
    if (siteKey && !token) {
      setErrors({ general: "Complete security verification first." });
      return;
    }
    lock.current = true;
    setStarting(true);
    try {
      await onStartChat(result.contact, token);
    } catch (err) {
      const msg = err.message || "Unable to start chat.";
      setErrors({ ...contactErrorsFromApi(err), general: msg });
      onNotice?.(msg, "error");
      setVerification(null);
      setChallenge((x) => x + 1);
    } finally {
      lock.current = false;
      setStarting(false);
    }
  }
  return (
    <div className="chatbot-form-body">
      <div className="chatbot-form-intro">
        <h3>{config.widget.greeting}</h3>
        <p>Tell us a bit about yourself to start chatting.</p>
      </div>
      <form className="chatbot-customer-form" onSubmit={submit} noValidate>
        {CONTACT_FIELDS.filter((f) => modes[f.key] !== "off").map((f) => (
          <div className="chatbot-field" key={f.key}>
            <label htmlFor={`official-chat-${f.key}`}>
              {f.label}{" "}
              {modes[f.key] === "optional" && <small>(optional)</small>}
            </label>
            <div
              className={f.key === "phone" ? "chatbot-phone-row" : undefined}
            >
              {f.key === "phone" && (
                <select
                  aria-label="Phone country code"
                  value={dial}
                  disabled={starting}
                  onChange={(e) => {
                    setDial(e.target.value);
                    setErrors((old) => ({ ...old, phone: "" }));
                  }}
                >
                  <option value="">International</option>
                  <option value="+92">PK +92</option>
                  <option value="+1">US/CA +1</option>
                  <option value="+44">UK +44</option>
                  <option value="+971">UAE +971</option>
                  <option value="+966">SA +966</option>
                  <option value="+91">IN +91</option>
                  <option value="+61">AU +61</option>
                </select>
              )}
              <input
                id={`official-chat-${f.key}`}
                type={f.type}
                name={f.key}
                value={values[f.key]}
                autoComplete={f.autoComplete}
                placeholder={
                  f.key === "phone" && dial ? "Phone number" : f.placeholder
                }
                required={modes[f.key] === "required"}
                disabled={starting}
                aria-invalid={Boolean(errors[f.key])}
                onChange={(e) => change(f.key, e.target.value)}
              />
            </div>
            {errors[f.key] && (
              <small className="chatbot-field-error" role="alert">
                {errors[f.key]}
              </small>
            )}
          </div>
        ))}
        {connectionError && (
          <div className="chatbot-api-error" role="alert">
            {connectionError}{" "}
            <button
              type="button"
              className="chatbot-retry"
              onClick={onRetryConfig}
            >
              Retry connection
            </button>
          </div>
        )}
        {siteKey && (
          <ChatbotVerification
            key={`${siteKey}:${challenge}`}
            siteKey={siteKey}
            onToken={(value) =>
              setVerification(value ? { key: siteKey, token: value } : null)
            }
            locked={starting}
          />
        )}
        {(errors.general || error) && (
          <div role="alert" className="chatbot-api-error">
            {errors.general || error}
          </div>
        )}
        <button
          className="chatbot-start-button"
          disabled={
            starting || Boolean(siteKey && !token) || Boolean(connectionError)
          }
          type="submit"
        >
          {starting
            ? "Connecting…"
            : siteKey && !token
              ? "Complete verification to start"
              : "Start chat"}
        </button>
        <small>
          <ShieldCheck size={14} /> Your details are used to support this
          conversation.
        </small>
      </form>
    </div>
  );
}
