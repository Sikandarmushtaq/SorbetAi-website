import { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspace } from "../../../context/WorkspaceContext";
import { campaignReleaseApi } from "../../../services/dashboard/campaignRelease.api";
import "./ReleaseUI.css";
import { useOptionalDashboardToast } from "../common/DashboardToastProvider";
import { useOptionalAdminToast } from "../../admin/AdminToastProvider";

export function usePermission(key) {
  const { selected } = useWorkspace() || {};
  return (
    selected?.access_manifest?.can_access === true &&
    selected.access_manifest.permissions.includes(key)
  );
}
export function useReleaseConfig() {
  const { accessRevision } = useWorkspace() || {};
  const [config, setConfig] = useState(null),
    [error, setError] = useState("");
  const refresh = useCallback(
    (signal) =>
      campaignReleaseApi
        .config(signal)
        .then((data) => {
          if (!signal?.aborted) {
            setConfig(data);
            setError("");
          }
        })
        .catch((e) => {
          if (!signal?.aborted) {
            setConfig(null);
            setError(e.message);
          }
        }),
    [],
  );
  useEffect(() => {
    const c = new AbortController();
    const read = () => refresh(c.signal);
    read();
    const timer = setInterval(read, 30000);
    window.addEventListener("focus", read);
    return () => {
      c.abort();
      clearInterval(timer);
      window.removeEventListener("focus", read);
    };
  }, [refresh, accessRevision]);
  return { config, error, refresh };
}
export function usePage(load, query) {
  const fingerprint = JSON.stringify(query);
  const [items, setItems] = useState([]),
    [cursor, setCursor] = useState(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const revision = useRef(0);
  const request = useRef(null);
  const run = useCallback(
    async (next, more = false) => {
      request.current?.abort();
      const c = new AbortController();
      request.current = c;
      const gen = ++revision.current;
      setLoading(true);
      setError("");
      if (!more) {
        setItems([]);
        setCursor(null);
      }
      try {
        const data = await load(
          { ...JSON.parse(fingerprint), ...(next ? { cursor: next } : {}) },
          c.signal,
        );
        if (gen !== revision.current || c.signal.aborted) return;
        if (!Array.isArray(data?.items))
          throw new Error("Unexpected list response.");
        setItems((old) =>
          more
            ? [
                ...new Map(
                  [...old, ...data.items].map((x, i) => [
                    x.id || x.contact_id || i,
                    x,
                  ]),
                ).values(),
              ]
            : data.items,
        );
        setCursor(data.next_cursor || null);
      } catch (e) {
        if (gen === revision.current && !c.signal.aborted) setError(e.message);
      } finally {
        if (gen === revision.current && !c.signal.aborted) setLoading(false);
      }
    },
    [load, fingerprint],
  );
  const stop = useCallback(() => {
    revision.current++;
    request.current?.abort();
  }, []);
  useEffect(() => {
    run();
    return stop;
  }, [run, stop]);
  const reload = useCallback(() => run(), [run]);
  const more = useCallback(() => run(cursor, true), [run, cursor]);
  return { items, cursor, error, loading, reload, more };
}
export function useMutation() {
  const adminToast = useOptionalAdminToast();
  const dashboardToast = useOptionalDashboardToast();
  const toast = adminToast || dashboardToast;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    keys = useRef(new Map());
  const key = (name, body) => {
    const fingerprint = JSON.stringify([name, body]);
    if (!keys.current.has(fingerprint))
      keys.current.set(fingerprint, crypto.randomUUID());
    return keys.current.get(fingerprint);
  };
  const done = (name, body) =>
    keys.current.delete(JSON.stringify([name, body]));
  async function run(fn, after, feedback = {}) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await fn();
      // An accepted request is not necessarily a completed import or delivered message.
      const resultNotice = feedback.result?.(result);
      if (resultNotice) {
        const type = ["success", "error", "warning", "info"].includes(resultNotice.type) ? resultNotice.type : "info";
        toast?.[type]?.(resultNotice.title, resultNotice.detail);
      } else if (feedback.success !== false) toast?.success(feedback.success || "Request completed");
      try { await after?.(result); } catch (refreshError) {
        setError(refreshError.message);
        toast?.warning("Request completed, but the view could not refresh", refreshError.message);
      }
      return result;
    } catch (e) {
      const message = [
          e.message,
          ...(Array.isArray(e.errors)
            ? e.errors.map((x) =>
                [x.field, x.message].filter(Boolean).join(": "),
              )
            : []),
          ...(e.data?.campaigns || []).map((x) => x.name),
        ]
          .filter(Boolean)
          .join(" · ") || "Please try again.";
      setError(message);
      toast?.error(feedback.error || "Request failed", message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run, key, done, setError };
}
export const Button = ({ children, primary = false, ...props }) => (
  <button
    type="button"
    className={primary ? "cr-button cr-primary" : "cr-button"}
    {...props}
  >
    {children}
  </button>
);
export const Field = ({ label, children }) => (
  <label className="cr-field">
    <span>{label}</span>
    {children}
  </label>
);
export const Panel = ({ children, ...props }) => (
  <section className="cr-panel" {...props}>
    {children}
  </section>
);
export const ErrorText = ({ value }) =>
  value ? (
    <p className="cr-error" role="alert">
      {value}
    </p>
  ) : null;
export const Pill = ({ value }) => (
  <span
    className={
      "cr-pill " +
      ([
        "approved",
        "completed",
        "opted_in",
        "active",
        "sent",
        "delivered",
        "read",
      ].includes(value)
        ? "cr-ok"
        : ["failed", "rejected", "opted_out", "disabled", "cancelled"].includes(
              value,
            )
          ? "cr-bad"
          : "")
    }
  >
    {String(value || "—").replaceAll("_", " ")}
  </span>
);
export const PageEnd = ({ page }) => (
  <>
    <ErrorText value={page.error} />
    {page.loading ? (
      <p role="status">Loading…</p>
    ) : !page.error && !page.items.length ? (
      <p className="cr-muted">No records found.</p>
    ) : null}
    {page.cursor && (
      <Button disabled={page.loading} onClick={page.more}>
        Load more
      </Button>
    )}
  </>
);
export const Header = ({ title, description, children }) => (
  <header className="cr-heading">
    <div>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
    <div className="cr-actions">{children}</div>
  </header>
);
export const FeatureNotice = ({ config, error }) => (
  <Panel>
    {error ? (
      <ErrorText value={error} />
    ) : !config ? (
      <p>Checking availability…</p>
    ) : (
      <>
        <h3>Campaign features unavailable</h3>
        <p>
          {config.disabled_reason === "disabled_for_workspace"
            ? "Disabled by your platform administrator."
            : "Not launched yet."}
        </p>
      </>
    )}
  </Panel>
);
