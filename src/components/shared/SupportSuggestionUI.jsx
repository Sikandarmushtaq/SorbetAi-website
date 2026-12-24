import { useEffect, useState, useRef } from "react";
import { getDashboardFormErrors } from "../dashboard/common/dashboardFormErrors";
import {
  recordsOf,
  totalOf,
  detailOf,
} from "../../services/supportSuggestionClient";
import "./SupportSuggestionUI.css";

export const PAGE_SIZE = 20;
export const TYPES = [
  "Feature Request",
  "Bug Report",
  "Remove / Change",
  "Improvement",
  "Other",
];
export const MODERATION = ["pending", "approved", "rejected", "hidden"];
export const IMPLEMENTATION = [
  "under_review",
  "planned",
  "in_progress",
  "implemented",
  "declined",
];
export const STATUSES = ["open", "in_progress", "resolved", "closed"];
export const CATEGORIES = [
  "general",
  "billing",
  "ai",
  "whatsapp",
  "bug_report",
];
export const PRIORITIES = ["low", "normal", "high", "urgent"];
export const label = (v) => String(v ?? "—").replace(/_/g, " ");
export const dateLabel = (v) =>
  v && !Number.isNaN(new Date(v).getTime())
    ? new Date(v).toLocaleString()
    : "—";
export const recordId = (v) =>
  v?.id ?? v?.ticket_id ?? v?.suggestion_id ?? v?.uuid;
export function useDebounce(value) {
  const [result, setResult] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setResult(value), 300);
    return () => clearTimeout(t);
  }, [value]);
  return result;
}
export function useModuleList(api, key, query, revision, poll = false) {
  const serialized = JSON.stringify(query);
  const [state, setState] = useState({
    rows: [],
    total: null,
    loading: true,
    error: "",
  });
  useEffect(() => {
    let active = true,
      busy = false;
    const controller = new AbortController();
    async function load(silent = false) {
      if (busy) return;
      busy = true;
      if (!silent)
        setState({ rows: [], total: null, loading: true, error: "" });
      try {
        const data = await api.request({
          query: JSON.parse(serialized),
          signal: controller.signal,
        });
        const rows = recordsOf(data, key);
        if (active)
          setState({ rows, total: totalOf(data), loading: false, error: "" });
      } catch (err) {
        if (active)
          setState((old) => ({ ...old, loading: false, error: err.message }));
      } finally {
        busy = false;
      }
    }
    load();
    const tick = () => {
      if (document.visibilityState === "visible") load(true);
    };
    const timer = poll ? setInterval(tick, 30000) : null;
    if (poll) window.addEventListener("focus", tick);
    return () => {
      active = false;
      controller.abort();
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [api, key, serialized, revision, poll]);
  return state;
}
export function useModuleDetail(api, key, id, revision, poll = false) {
  const [state, setState] = useState({
    id: null,
    detail: null,
    loading: false,
    error: "",
  });
  useEffect(() => {
    let active = true,
      busy = false;
    const controller = new AbortController();
    if (!id) {
      setState({ id: null, detail: null, loading: false, error: "" });
      return () => controller.abort();
    }
    async function load(silent = false) {
      if (busy) return;
      busy = true;
      if (!silent) setState({ id, detail: null, loading: true, error: "" });
      try {
        const data = await api.request({ id, signal: controller.signal });
        const detail = detailOf(data, key);
        // Some envelopes include the thread and identity next to ticket/suggestion.
        const merged = data?.[key] ? { ...data, ...detail } : detail;
        if (active) setState({ id, detail: merged, loading: false, error: "" });
      } catch (err) {
        if (active)
          setState((old) => ({
            ...old,
            id,
            loading: false,
            error: err.message,
          }));
      } finally {
        busy = false;
      }
    }
    load();
    const tick = () => {
      if (document.visibilityState === "visible") load(true);
    };
    const timer = poll ? setInterval(tick, 30000) : null;
    if (poll) window.addEventListener("focus", tick);
    return () => {
      active = false;
      controller.abort();
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [api, key, id, revision, poll]);
  return state.id === id
    ? state
    : { detail: null, loading: Boolean(id), error: "" };
}
export function Filter({ title, value, onChange, options, all = true }) {
  return (
    <label className="bss-filter">
      {title}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {all && <option value="">All</option>}
        {options.map((v) => (
          <option key={v} value={v}>
            {label(v)}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Pager({ page, setPage, total, count, disabled }) {
  const next = total == null ? count === PAGE_SIZE : page * PAGE_SIZE < total;
  return (
    <div className="bss-pager">
      <button
        type="button"
        disabled={disabled || page <= 1}
        onClick={() => setPage((p) => p - 1)}
      >
        Previous
      </button>
      <span>
        Page {page}
        {total == null
          ? ""
          : ` of ${Math.max(1, Math.ceil(total / PAGE_SIZE))}`}
      </span>
      <button
        type="button"
        disabled={disabled || !next}
        onClick={() => setPage((p) => p + 1)}
      >
        Next
      </button>
    </div>
  );
}
export function FieldErrors({ error, field }) {
  if (!error) return null;
  const parsed = getDashboardFormErrors(error, { type: "category" });
  const value = field ? parsed.fields[field] : parsed.summary;
  return value ? (
    <small className="bss-error" role="alert">
      {value}
    </small>
  ) : null;
}
export function ErrorBox({ error, retry }) {
  return error ? (
    <div className="bss-error" role="alert">
      {error}
      {retry && (
        <button type="button" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  ) : null;
}
export function Attachments({ api, ticketId, attachments, notify }) {
  const [busy, setBusy] = useState({});
  async function download(file) {
    const id = file.id ?? file.attachment_id;
    if (!id || busy[id]) return;
    setBusy((v) => ({ ...v, [id]: true }));
    try {
      const data = await api.request({
        id: ticketId,
        segments: ["attachments", id, "download"],
      });
      const url = new URL(data?.download_url);
      if (
        url.protocol !== "https:" &&
        !(
          url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        )
      )
        throw new Error("Invalid download URL.");
      const link = document.createElement("a");
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
      notify("Download link received.", "info");
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy((v) => ({ ...v, [id]: false }));
    }
  }
  return Array.isArray(attachments) && attachments.length > 0 ? (
    <div className="bss-files">
      {attachments.map((f, i) => (
        <button
          key={f.id ?? f.attachment_id ?? i}
          type="button"
          disabled={busy[f.id ?? f.attachment_id] || !(f.id ?? f.attachment_id)}
          onClick={() => download(f)}
        >
          {busy[f.id ?? f.attachment_id]
            ? "Opening…"
            : `Download ${f.filename ?? f.file_name ?? f.name ?? "attachment"}`}
        </button>
      ))}
    </div>
  ) : null;
}
export function ReplyComposer({ api, ticketId, status, notify, refresh }) {
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const inputRef = useRef(null);
  const needsMessage = files.length > 0 && !message.trim();

  if (String(status).toLowerCase() === "closed") {
    return (
      <p className="bss-muted">This ticket is closed. Replies are disabled.</p>
    );
  }

  function selectFiles(e) {
    const next = Array.from(e.target.files || []);
    e.target.value = "";
    if (!next.length) return;
    const invalid = next.some(
      (f) =>
        !/\.(pdf|jpe?g|png)$/i.test(f.name) ||
        f.size > 3 * 1024 * 1024 ||
        (f.type &&
          !["application/pdf", "image/jpeg", "image/png"].includes(f.type)),
    );
    if (invalid || files.length + next.length > 5) {
      setError(
        new Error("Attach up to 5 PDF, JPG or PNG files, each at most 3 MiB."),
      );
      return;
    }
    setError(null);
    setFiles((old) => [...old, ...next]);
  }

  async function send(e) {
    e.preventDefault();
    if (lock.current || !message.trim()) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("message", message.trim());
      files.forEach((f) => body.append("attachments", f));
      await api.request({
        method: "POST",
        id: ticketId,
        action: "replies",
        body,
      });
      setMessage("");
      setFiles([]);
      notify("Reply sent.", "success");
      refresh();
    } catch (err) {
      setError(err);
      notify(err.message, "error");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="bss-reply" onSubmit={send}>
      <label>
        Reply (required)
        <textarea
          required
          maxLength={5000}
          rows={3}
          value={message}
          disabled={busy}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Write your reply or describe the attached screenshot…"
        />
      </label>
      <FieldErrors error={error} field="message" />
      <div className="bss-attachment-picker">
        <span>Attachments (optional)</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png"
          hidden
          disabled={busy || files.length >= 5}
          onChange={selectFiles}
        />
        <button
          type="button"
          className="bss-attach-button"
          disabled={busy || files.length >= 5}
          onClick={() => inputRef.current?.click()}
        >
          {files.length ? "Add more files" : "Attach files"}
        </button>
        <span className="bss-muted" aria-live="polite">
          {files.length} of 5 files selected · PDF, JPG, PNG · 3 MiB each
        </span>
      </div>
      {files.length > 0 && (
        <div className="bss-selected-files">
          {files.map((f, i) => (
            <div className="bss-selected-file" key={`${f.name}-${i}`}>
              <span>
                {f.name}
                <small>{Math.ceil(f.size / 1024)} KB</small>
              </span>
              <button
                type="button"
                disabled={busy}
                aria-label={`Remove ${f.name}`}
                onClick={() => setFiles((old) => old.filter((_, j) => i !== j))}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
      {needsMessage && (
        <p className="bss-reply-hint" role="status">
          File attached. Write a short reply to send it. A message is required
          by the support API.
        </p>
      )}
      <FieldErrors error={error} field="attachments" />
      <FieldErrors error={error} />
      <button
        className="bss-primary"
        type="submit"
        disabled={busy || !message.trim()}
      >
        {busy
          ? "Sending…"
          : files.length
            ? `Send reply with ${files.length} ${files.length === 1 ? "file" : "files"}`
            : "Send reply"}
      </button>
    </form>
  );
}
