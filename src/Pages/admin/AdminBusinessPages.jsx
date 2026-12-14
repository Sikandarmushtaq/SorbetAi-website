import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Brain,
  Radio,
  Globe,
  MessageCircle,
  MessageSquare,
  Camera,
  RefreshCw,
  UserRound,
  FileText,
  Plus,
  Trash2,
  Send,
  BarChart3,
  Bot,
  RotateCcw,
  Sparkles,
  Clock,
  Settings as SettingsIcon,
  BookOpen,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  identityApi,
  canChangePassword,
} from "../../services/profileIdentity.api";
import { isPlatformSuperadmin } from "../../services/auth.api";
import { clearStoredSession } from "../../services/apiClient";
import { adminBusinessApi as api } from "../../services/admin/adminBusinessApi";
import { useAdminToast } from "../../components/admin/AdminToastProvider";
import { AdminPageHeader } from "../../components/admin/AdminUI";
import "./AdminBusinessPages.css";

const list = (data, key = "items") =>
  Array.isArray(data)
    ? data
    : Array.isArray(data?.[key])
      ? data[key]
      : Array.isArray(data?.items)
        ? data.items
        : [];
const record = (data, key) => data?.[key] || data || {};
const shown = (value) =>
  value == null || value === ""
    ? "—"
    : typeof value === "boolean"
      ? value
        ? "Yes"
        : "No"
      : String(value);
const date = (value) =>
  value && !Number.isNaN(new Date(value).getTime())
    ? new Date(value).toLocaleString()
    : "—";
const identityName = (user) =>
  [user?.first_name, user?.last_name].filter(Boolean).join(" ") ||
  user?.full_name ||
  user?.name ||
  "Platform Admin";
const safeImage = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
};
const IdentityContext = createContext(null);
export function AdminIdentityProvider({ children }) {
  const { user, refreshUser, syncUser } = useAuth();
  const [snapshot, setSnapshot] = useState(null);
  const visibleUser = snapshot?.id === user?.id ? snapshot : user;
  const refreshIdentity = async () => {
    const fresh = await syncUser();
    if (
      !fresh ||
      fresh.id !== user?.id ||
      fresh.is_verified !== true ||
      !isPlatformSuperadmin(fresh)
    ) {
      await refreshUser(true);
      throw new Error(
        "The updated administrator identity could not be verified.",
      );
    }
    setSnapshot(fresh);
    return fresh;
  };
  return (
    <IdentityContext.Provider value={{ user: visibleUser, refreshIdentity }}>
      {children}
    </IdentityContext.Provider>
  );
}
export function useAdminIdentity() {
  const context = useContext(IdentityContext);
  if (!context) throw new Error("AdminIdentityProvider is required.");
  return context;
}
export function AdminAvatar({ user, className = "" }) {
  const url = safeImage(user?.avatar_url);
  const [failed, setFailed] = useState("");
  const initials = identityName(user)
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
  return (
    <span className={`bb-admin-profile-avatar bb-own-avatar ${className}`}>
      {url && failed !== url ? (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(url)}
        />
      ) : (
        initials || <UserRound size={18} />
      )}
    </span>
  );
}

function Button({ children, primary = false, ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`bb-admin-btn ${primary ? "bb-admin-btn-primary" : "bb-admin-btn-light"}`}
    >
      {children}
    </button>
  );
}
function Page({ title, description, children }) {
  return (
    <div className="bb-own-page">
      <AdminPageHeader
        title={title}
        eyebrow="BELLBEE CONTROL CENTER"
        description={description}
      />
      {children}
    </div>
  );
}
function Panel({ title, description, children }) {
  return (
    <section className="dp-panel bb-admin-panel bb-own-card">
      <div className="bb-own-card-content">
        <h2>{title}</h2>
        {description && <p className="bb-own-muted">{description}</p>}
        {children}
      </div>
    </section>
  );
}
function useResource(key, segments = [], query = {}, enabled = true) {
  const segmentKey = JSON.stringify(segments),
    queryKey = JSON.stringify(query);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ data: null, loading: true, error: "" });
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    if (!enabled) {
      setState({ data: null, loading: false, error: "" });
      return undefined;
    }
    if (!api.configured(key)) {
      setState({
        data: null,
        loading: false,
        error:
          "Backend endpoint not configured. Add the approved API path in .env.",
      });
      return undefined;
    }
    setState({ data: null, loading: true, error: "" });
    Promise.resolve()
      .then(() =>
        api.request(key, {
          segments: JSON.parse(segmentKey),
          query: JSON.parse(queryKey),
          signal: controller.signal,
        }),
      )
      .then((data) => {
        if (active) setState({ data, loading: false, error: "" });
      })
      .catch((error) => {
        if (active)
          setState({
            data: null,
            loading: false,
            error: error.message || "Unable to load data.",
          });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [key, segmentKey, queryKey, revision, enabled]);
  return {
    ...state,
    reload,
    configured: api.configured(key),
    ready:
      api.configured(key) &&
      !state.loading &&
      !state.error &&
      state.data != null,
  };
}
function Feedback({ resource }) {
  if (resource.loading)
    return (
      <p className="bb-own-muted" role="status">
        Loading…
      </p>
    );
  if (resource.error)
    return (
      <div
        className={resource.configured ? "bb-own-error" : "bb-own-config"}
        role="status"
      >
        {resource.configured
          ? resource.error
          : "API not configured yet. You can view the layout and prepare inputs; saving is unavailable."}
        {resource.configured && (
          <Button onClick={resource.reload}>
            <RefreshCw size={14} /> Retry
          </Button>
        )}
      </div>
    );
  return null;
}
function useAction() {
  const toast = useAdminToast();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [fields, setFields] = useState({});
  const run = async (label, operation, after) => {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError("");
    setFields({});
    const pending = toast.loading(label, "Processing your request…");
    try {
      const result = await operation();
      if (after) {
        try {
          await after(result);
        } catch (refreshError) {
          const message = `Request accepted; follow-up failed: ${refreshError.message || "refresh the page."}`;
          setError(message);
          toast.warning(label, message);
          return true;
        }
      }
      toast.success(label, "The server accepted the request.");
      return true;
    } catch (failure) {
      const message = failure?.message || "Request failed.";
      const next = {};
      if (Array.isArray(failure?.errors))
        failure.errors.forEach((item) => {
          const field = item.field || item.loc?.slice(-1)[0];
          if (field) next[field] = item.message || item.msg || message;
        });
      else if (failure?.errors && typeof failure.errors === "object") {
        Object.entries(failure.errors).forEach(([field, value]) => {
          const first = Array.isArray(value) ? value[0] : value;
          next[field] =
            typeof first === "string"
              ? first
              : first?.message || first?.msg || message;
        });
      }
      setError(message);
      setFields(next);
      toast.error(label, message);
      return false;
    } finally {
      toast.dismiss(pending);
      locked.current = false;
      setBusy(false);
    }
  };
  return {
    busy,
    error,
    fields,
    run,
    clear: () => {
      setError("");
      setFields({});
    },
  };
}
function Field({
  name,
  label,
  value,
  onChange,
  type = "text",
  options,
  error,
  required = false,
  disabled = false,
}) {
  return (
    <label className="bb-own-field">
      <span>
        {label}
        {required && " *"}
      </span>
      {type === "textarea" ? (
        <textarea
          value={value ?? ""}
          onChange={(e) => onChange?.(e.target.value)}
          required={required}
          disabled={disabled}
        />
      ) : type === "checkbox" ? (
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange?.(e.target.checked)}
          disabled={disabled}
        />
      ) : options ? (
        <select
          value={value ?? ""}
          onChange={(e) => onChange?.(e.target.value)}
          required={required}
          disabled={disabled}
        >
          <option value="">Select…</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          type={type}
          value={value ?? ""}
          onChange={(e) => onChange?.(e.target.value)}
          required={required}
          disabled={disabled}
        />
      )}
      {error && <small role="alert">{error}</small>}
    </label>
  );
}
function ErrorText({ action }) {
  return action.error ? (
    <p className="bb-own-error" role="alert">
      {action.error}
    </p>
  ) : null;
}
function Metrics({ entries }) {
  return (
    <div className="bb-own-grid">
      {entries.map(([label, value]) => (
        <div className="bb-own-metric bb-own-card" key={label}>
          <div className="bb-own-card-content">
            <small>{label}</small>
            <strong>{shown(value)}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}

const setupFields = [
  ["business_name", "Business name"],
  ["description", "Business description", "textarea"],
  ["support_email", "Support email", "email"],
  ["support_phone", "Support phone", "tel"],
  ["website_url", "Official website", "url"],
  ["timezone", "Support timezone"],
];
const behaviorFields = [
  ["instructions", "AI instructions", "textarea"],
  ["tone", "Tone", "text", ["friendly", "professional", "concise"]],
  ["fallback_message", "Fallback reply", "textarea"],
  ["human_handover", "Allow human handover", "checkbox"],
];
const automationFields = [
  ["enabled", "Enable AI replies", "checkbox"],
  ["welcome_message", "Welcome message", "textarea"],
  ["away_message", "Outside-hours reply", "textarea"],
  ["respect_support_hours", "Respect support hours", "checkbox"],
  ["human_handover", "Allow human handover", "checkbox"],
];
function Settings({ resourceKey, title, schema, wrapper, method = "PATCH" }) {
  const resource = useResource(resourceKey),
    action = useAction();
  const [values, setValues] = useState({});
  useEffect(() => {
    if (resource.data) {
      const data = record(resource.data, wrapper);
      setValues(Object.fromEntries(schema.map(([key]) => [key, data[key]])));
    }
  }, [resource.data, schema, wrapper]);
  const update = (key, value) => setValues((old) => ({ ...old, [key]: value }));
  const save = (e) => {
    e.preventDefault();
    if (!resource.ready || action.busy) return;
    action.run(
      "Save settings",
      () =>
        api.request(resourceKey, {
          method,
          body: Object.fromEntries(
            Object.entries(values).filter(([, v]) => v !== undefined),
          ),
        }),
      resource.reload,
    );
  };
  return (
    <Panel
      title={title}
      description={
        resourceKey === "setup"
          ? "Basic details used to personalise official Bellbee support replies."
          : "Manage how the official Bellbee AI communicates with customers."
      }
    >
      <Feedback resource={resource} />
      <div className="bb-own-form-layout">
        <form onSubmit={save}>
          <div className="bb-own-grid">
            {schema.map(([key, label, type, options]) => (
              <div
                key={key}
                className={
                  type === "textarea" || key === "business_name"
                    ? "bb-own-wide"
                    : ""
                }
              >
                <Field
                  name={key}
                  label={label}
                  type={type}
                  options={options}
                  value={values[key]}
                  onChange={(v) => update(key, v)}
                  error={action.fields[key]}
                  disabled={resource.loading || action.busy}
                />
              </div>
            ))}
          </div>
          <ErrorText action={action} />
          <div className="bb-own-actions">
            <Button
              type="submit"
              primary
              disabled={!resource.ready || action.busy}
            >
              {action.busy ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
        <aside className="bb-own-help">
          <strong>Why this matters</strong>
          <p>
            {resourceKey === "setup"
              ? "The business name, contact details and description help the AI explain Bellbee services accurately."
              : "Keep instructions consistent across WhatsApp, website chat, Facebook and Instagram."}
          </p>
          <p>
            Only backend-confirmed changes are saved. Unsaved inputs are local
            to this screen and are replaced when server data loads.
          </p>
        </aside>
      </div>
    </Panel>
  );
}
const weekdays = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];
const blankHours = () =>
  weekdays.map((day) => ({
    day,
    enabled: false,
    opens_at: "09:00",
    closes_at: "17:00",
  }));
function SupportHours() {
  const resource = useResource("hours"),
    action = useAction();
  const [hours, setHours] = useState(blankHours);
  useEffect(() => {
    if (resource.data)
      setHours(
        blankHours().map((row) => ({
          ...row,
          ...list(resource.data, "hours").find((item) => item.day === row.day),
        })),
      );
  }, [resource.data]);
  const update = (day, key, value) =>
    setHours((old) =>
      old.map((row) => (row.day === day ? { ...row, [key]: value } : row)),
    );
  return (
    <Panel
      title="Support hours"
      description="Hours use the support timezone configured in Setup."
    >
      <Feedback resource={resource} />
      {!resource.ready && (
        <p className="bb-own-muted">
          Illustrative blank schedule — not confirmed business hours.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!resource.ready || action.busy) return;
          action.run(
            "Save support hours",
            () =>
              api.request("hours", {
                method: "PUT",
                body: {
                  hours: hours.map(({ day, enabled, opens_at, closes_at }) => ({
                    day,
                    enabled,
                    opens_at,
                    closes_at,
                  })),
                },
              }),
            resource.reload,
          );
        }}
      >
        {hours.map((row) => (
          <div className="bb-own-hours" key={row.day}>
            <strong>{row.day}</strong>
            <Field
              label="Open"
              type="checkbox"
              value={row.enabled}
              onChange={(v) => update(row.day, "enabled", v)}
              disabled={resource.loading || action.busy}
            />
            <Field
              label="From"
              type="time"
              value={row.opens_at}
              onChange={(v) => update(row.day, "opens_at", v)}
              disabled={!row.enabled || resource.loading || action.busy}
              required={row.enabled}
            />
            <Field
              label="Until"
              type="time"
              value={row.closes_at}
              onChange={(v) => update(row.day, "closes_at", v)}
              disabled={!row.enabled || resource.loading || action.busy}
              required={row.enabled}
            />
          </div>
        ))}
        <ErrorText action={action} />
        <div className="bb-own-actions">
          <Button
            primary
            type="submit"
            disabled={!resource.ready || action.busy}
          >
            {action.busy ? "Saving…" : "Save hours"}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
const knowledgeSchemas = {
  faqs: [
    ["question", "Question"],
    ["answer", "Answer", "textarea"],
  ],
  plans: [
    ["title", "Plan / pricing title"],
    ["content", "Approved pricing information", "textarea"],
  ],
  training: [
    ["question", "Customer message"],
    ["answer", "Approved AI reply", "textarea"],
  ],
};
function KnowledgeEntries({ resourceKey, title }) {
  const resource = useResource(resourceKey),
    action = useAction(),
    schema = knowledgeSchemas[resourceKey];
  const [values, setValues] = useState({}),
    [editing, setEditing] = useState(null);
  const clear = () => {
    setValues({});
    setEditing(null);
  };
  const rows = list(resource.data, resourceKey);
  const valid = schema.every(([key]) => String(values[key] || "").trim());
  return (
    <Panel
      title={title}
      description="Add approved knowledge for Bellbee's official AI assistant."
    >
      <Feedback resource={resource} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!resource.ready || action.busy || !valid) return;
          action.run(
            editing ? "Update knowledge" : "Add knowledge",
            () =>
              api.request(resourceKey, {
                method: editing ? "PATCH" : "POST",
                segments: editing ? [editing] : [],
                body: Object.fromEntries(
                  schema.map(([key]) => [
                    key,
                    String(values[key] || "").trim(),
                  ]),
                ),
              }),
            () => {
              clear();
              resource.reload();
            },
          );
        }}
      >
        <div className="bb-own-grid">
          {schema.map(([key, label, type]) => (
            <div key={key} className={type === "textarea" ? "bb-own-wide" : ""}>
              <Field
                name={key}
                label={label}
                type={type}
                required
                value={values[key]}
                onChange={(v) => setValues((old) => ({ ...old, [key]: v }))}
                error={action.fields[key]}
                disabled={action.busy}
              />
            </div>
          ))}
        </div>
        <div className="bb-own-actions">
          <Button
            primary
            type="submit"
            disabled={!resource.ready || action.busy || !valid}
          >
            <Plus size={16} />
            {editing ? "Save entry" : "Add entry"}
          </Button>
          {editing && (
            <Button onClick={clear} disabled={action.busy}>
              Cancel
            </Button>
          )}
        </div>
      </form>
      <ErrorText action={action} />
      <div className="bb-own-list">
        <h3>Saved entries</h3>
        {rows.length ? (
          rows.map((row, i) => (
            <article className="bb-own-row" key={row.id || i}>
              <div>
                <strong>{shown(row[schema[0][0]])}</strong>
                <p>{shown(row[schema[1][0]])}</p>
              </div>
              <div className="bb-own-actions">
                <Button
                  disabled={!row.id || !resource.ready || action.busy}
                  onClick={() => {
                    setEditing(row.id);
                    setValues(
                      Object.fromEntries(
                        schema.map(([key]) => [key, row[key] || ""]),
                      ),
                    );
                  }}
                >
                  Edit
                </Button>
                <Button
                  disabled={!row.id || !resource.ready || action.busy}
                  onClick={() => {
                    if (window.confirm("Delete this knowledge entry?"))
                      action.run(
                        "Delete entry",
                        () =>
                          api.request(resourceKey, {
                            method: "DELETE",
                            segments: [row.id],
                          }),
                        () => {
                          clear();
                          resource.reload();
                        },
                      );
                  }}
                >
                  <Trash2 size={15} /> Delete
                </Button>
              </div>
            </article>
          ))
        ) : (
          <p className="bb-own-empty">
            {resource.ready
              ? "No knowledge entries yet."
              : "Saved entries will appear here when backend data is available."}
          </p>
        )}
      </div>
    </Panel>
  );
}
function Documents() {
  const resource = useResource("documents"),
    action = useAction(),
    [file, setFile] = useState(null);
  const input = useRef(null);
  const rows = list(resource.data, "documents");
  return (
    <Panel
      title="Documents"
      description="Upload approved Bellbee support files for processing."
    >
      <Feedback resource={resource} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!file || !resource.ready || action.busy) return;
          const body = new FormData();
          body.append("file", file);
          action.run(
            "Upload document",
            () => api.request("documents", { method: "POST", body }),
            () => {
              setFile(null);
              if (input.current) input.current.value = "";
              resource.reload();
            },
          );
        }}
      >
        <label className="bb-own-field bb-own-upload">
          <FileText size={28} />
          <span>Choose a support document</span>
          <small>PDF, DOCX, TXT or CSV</small>
          <input
            ref={input}
            type="file"
            accept=".pdf,.docx,.txt,.csv"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            disabled={action.busy}
          />
        </label>
        <div className="bb-own-actions">
          <Button
            primary
            type="submit"
            disabled={!file || !resource.ready || action.busy}
          >
            Upload document
          </Button>
        </div>
      </form>
      <ErrorText action={action} />
      <div className="bb-own-list">
        <h3>Uploaded documents</h3>
        {rows.length ? (
          rows.map((row, i) => (
            <article className="bb-own-row" key={row.id || i}>
              <FileText size={18} />
              <div>
                <strong>{shown(row.filename || row.name)}</strong>
                <p>Processing: {shown(row.status)}</p>
              </div>
              <Button
                disabled={!row.id || !resource.ready || action.busy}
                onClick={() => {
                  if (window.confirm("Delete document?"))
                    action.run(
                      "Delete document",
                      () =>
                        api.request("documents", {
                          method: "DELETE",
                          segments: [row.id],
                        }),
                      resource.reload,
                    );
                }}
              >
                Remove
              </Button>
            </article>
          ))
        ) : (
          <p className="bb-own-empty">
            {resource.ready
              ? "No documents uploaded yet."
              : "Document list unavailable until backend data loads."}
          </p>
        )}
      </div>
    </Panel>
  );
}
function WebsiteTraining() {
  const resource = useResource("website"),
    action = useAction(),
    [url, setUrl] = useState("");
  const website = record(resource.data, "website");
  useEffect(() => {
    if (resource.data) setUrl(record(resource.data, "website").url || "");
  }, [resource.data]);
  return (
    <Panel
      title="Website training"
      description="Crawl the official Bellbee website; backend must validate permitted public URLs."
    >
      <Feedback resource={resource} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!resource.ready || action.busy || !url.trim()) return;
          action.run(
            "Request website crawl",
            () => {
              if (new URL(url).protocol !== "https:")
                throw new Error("Enter an HTTPS website URL.");
              return api.request("website", {
                method: "POST",
                segments: ["crawl"],
                body: { url: url.trim() },
              });
            },
            resource.reload,
          );
        }}
      >
        <Field
          label="Website URL"
          name="url"
          type="url"
          value={url}
          onChange={setUrl}
          required
          error={action.fields.url}
          disabled={resource.loading || action.busy}
        />
        <p className="bb-own-muted">
          Processing status: {shown(website.status)}
        </p>
        <ErrorText action={action} />
        <div className="bb-own-actions">
          <Button
            primary
            type="submit"
            disabled={!resource.ready || !url.trim() || action.busy}
          >
            Start crawl
          </Button>
          <Button
            disabled={!resource.ready || !website.url || action.busy}
            onClick={() => {
              if (window.confirm("Remove website knowledge?"))
                action.run(
                  "Remove website",
                  () => api.request("website", { method: "DELETE" }),
                  resource.reload,
                );
            }}
          >
            Remove
          </Button>
        </div>
      </form>
    </Panel>
  );
}
function AskAI({ resourceKey, title, description }) {
  const action = useAction();
  const toast = useAdminToast();
  const [text, setText] = useState(""),
    [messages, setMessages] = useState([]);
  const scrollRef = useRef(null);
  const configured = api.configured(resourceKey);
  const assistant = resourceKey === "assistant";
  useEffect(() => {
    if (scrollRef.current)
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, action.busy]);
  const submit = async (e) => {
    e.preventDefault();
    const message = text.trim();
    if (!configured || action.busy || !message) return;
    // Keep the existing admin-only POST contract. Do not call user sandbox endpoints.
    const success = await action.run(
      "Send AI request",
      async () => {
        const response = await api.request(resourceKey, {
          method: "POST",
          body: { text: message },
        });
        const reply =
          response?.reply?.content ||
          response?.reply?.text ||
          response?.reply ||
          response?.answer;
        if (typeof reply !== "string" || !reply.trim())
          throw new Error("No confirmed AI reply was returned.");
        return reply;
      },
      (reply) => {
        setMessages((old) => [
          ...old,
          { role: "user", text: message },
          { role: "assistant", text: reply },
        ]);
        setText("");
      },
    );
    // The failed message remains in the input for retry; no invented reply is displayed.
    return success;
  };
  const reset = () => {
    if (action.busy) return;
    setMessages([]);
    setText("");
    action.clear();
    toast.info("Chat cleared", "The local test transcript was cleared.");
  };
  return (
    <Panel title={title} description={description}>
      <div className="bb-own-test-head">
        <p>
          {assistant
            ? "Ask about Bellbee support knowledge. Suggestions never automatically modify the knowledge base."
            : "Chat with your Bellbee AI in a sandbox. The test endpoint must not send real customer messages or create live requests."}
        </p>
        <Button
          onClick={reset}
          disabled={action.busy || (!messages.length && !text && !action.error)}
        >
          <RotateCcw size={15} /> Reset
        </Button>
      </div>
      {!configured && (
        <p className="bb-own-config" role="status">
          {assistant ? "Brain Assistant" : "Test AI"} endpoint is not
          configured. The chat layout is ready; sending is unavailable.
        </p>
      )}
      <section className="bb-own-chat" aria-label={title}>
        {assistant && (
          <header className="bb-own-chat-header">
            <Sparkles size={22} />
            <div>
              <strong>Brain Assistant</strong>
              <small>Bellbee support knowledge</small>
            </div>
          </header>
        )}
        <div
          className="bb-own-chat-messages"
          ref={scrollRef}
          aria-live="polite"
        >
          {!messages.length && !action.busy && (
            <div className="bb-own-chat-welcome">
              {assistant ? <Sparkles size={30} /> : <Bot size={30} />}
              <p>
                {assistant
                  ? "Ask how to improve your AI knowledge."
                  : "Say hello to start testing your AI."}
              </p>
            </div>
          )}
          {messages.map((message, index) => (
            <div
              key={`${message.role}-${index}`}
              className={`bb-own-chat-bubble ${message.role}`}
            >
              {message.text}
            </div>
          ))}
          {action.busy && (
            <>
              <div className="bb-own-chat-bubble user">{text.trim()}</div>
              <div className="bb-own-chat-typing" role="status">
                <span />
                <span />
                <span /> Thinking…
              </div>
            </>
          )}
        </div>
        <ErrorText action={action} />
        {action.fields.text && (
          <small className="bb-own-chat-field-error" role="alert">
            {action.fields.text}
          </small>
        )}
        <form className="bb-own-chat-compose" onSubmit={submit}>
          <input
            aria-label="Message"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              assistant
                ? "Message the assistant…"
                : "Type a message as a customer would…"
            }
            disabled={action.busy}
          />
          <button
            type="submit"
            aria-label="Send message"
            title="Send message"
            disabled={!configured || action.busy || !text.trim()}
          >
            <Send size={17} />
          </button>
        </form>
      </section>
      <p className="bb-own-muted">
        This screen displays replies from the existing admin POST endpoint.
        Reset clears only the local transcript; server-side sessions and history
        require a separate approved API contract.
      </p>
    </Panel>
  );
}
function BrainOverview({ onNavigate }) {
  const resource = useResource("overview");
  const data = record(resource.data, "overview");
  return (
    <Panel
      title="What AI knows"
      description="Your official Bellbee knowledge overview."
    >
      <Feedback resource={resource} />
      <Metrics
        entries={[
          ["FAQs", data.faq_count],
          ["Pricing entries", data.plan_count],
          ["Documents", data.document_count],
          ["Website status", data.website_status],
          ["Training entries", data.training_count],
          ["AI status", data.status],
        ]}
      />
      <div className="bb-own-list">
        <h3>Manage knowledge and settings</h3>
        <div className="bb-own-grid bb-own-overview-links">
          {[
            ["Business setup", "Setup", SettingsIcon],
            ["Support hours", "Support Hours", Clock],
            ["Knowledge sources", "Knowledge", BookOpen],
            ["Test AI", "Test AI", Bot],
          ].map(([label, target, Icon]) => (
            <button
              type="button"
              key={target}
              onClick={() => onNavigate(target)}
            >
              <Icon size={21} />
              <strong>{label}</strong>
              <span>Open →</span>
            </button>
          ))}
        </div>
      </div>
      <div className="bb-own-note">
        <Brain size={20} /> Bellbee support knowledge is separate from customer
        workspaces.
      </div>
    </Panel>
  );
}
const brainTabs = [
  ["What AI Knows", Brain],
  ["Setup", SettingsIcon],
  ["Support Hours", Clock],
  ["Knowledge", BookOpen],
  ["AI Behaviour", SettingsIcon],
  ["Test AI", Bot],
  ["Brain Assistant", Sparkles],
];
const knowledgeTabs = [
  "FAQs",
  "Plans & Pricing",
  "Documents",
  "Website Training",
  "Chat Training",
];
function KnowledgeSection() {
  const [tab, setTab] = useState(knowledgeTabs[0]);
  return (
    <div className="bb-own-knowledge">
      <nav
        className="bb-own-tabs bb-own-subtabs"
        aria-label="Knowledge sources"
      >
        {knowledgeTabs.map((item) => (
          <button
            type="button"
            key={item}
            aria-pressed={tab === item}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </nav>
      <div key={tab}>
        {tab === "FAQs" ? (
          <KnowledgeEntries
            resourceKey="faqs"
            title="Frequently asked questions"
          />
        ) : tab === "Plans & Pricing" ? (
          <KnowledgeEntries
            resourceKey="plans"
            title="Approved plans and pricing"
          />
        ) : tab === "Documents" ? (
          <Documents />
        ) : tab === "Website Training" ? (
          <WebsiteTraining />
        ) : (
          <KnowledgeEntries resourceKey="training" title="Chat training" />
        )}
      </div>
    </div>
  );
}
export function AdminBrainPage() {
  const [tab, setTab] = useState(brainTabs[0][0]);
  return (
    <Page
      title="Bellbee AI Brain"
      description="Configure the official support assistant for all four Bellbee channels."
    >
      <nav className="bb-own-tabs" aria-label="Brain sections">
        {brainTabs.map(([item, Icon]) => (
          <button
            type="button"
            key={item}
            aria-pressed={tab === item}
            onClick={() => setTab(item)}
          >
            <Icon size={15} />
            {item}
          </button>
        ))}
      </nav>
      <div key={tab}>
        {tab === "What AI Knows" ? (
          <BrainOverview onNavigate={setTab} />
        ) : tab === "Setup" ? (
          <Settings
            resourceKey="setup"
            wrapper="setup"
            title="Bellbee business setup"
            schema={setupFields}
          />
        ) : tab === "Support Hours" ? (
          <SupportHours />
        ) : tab === "Knowledge" ? (
          <KnowledgeSection />
        ) : tab === "AI Behaviour" ? (
          <Settings
            resourceKey="behavior"
            wrapper="config"
            title="AI behaviour"
            schema={behaviorFields}
          />
        ) : tab === "Test AI" ? (
          <AskAI
            resourceKey="test"
            title="Test AI assistant"
            description="Test replies without sending them to real customers."
          />
        ) : (
          <AskAI
            resourceKey="assistant"
            title="Brain Assistant"
            description="Ask about the support knowledge."
          />
        )}
      </div>
    </Page>
  );
}
const channels = [
  ["whatsapp", "WhatsApp", MessageCircle],
  ["website", "Website Chatbot", Globe],
  ["facebook", "Facebook", MessageSquare],
  ["instagram", "Instagram", Camera],
];
function ChannelCard({ id, label, Icon, row, resource }) {
  const action = useAction();
  const connected = row?.connected === true || row?.status === "connected";
  const change = (name, method, segments, body, after = resource.reload) => {
    if (!resource.ready || action.busy) return;
    action.run(
      name,
      () =>
        api.request("channels", { method, segments: [id, ...segments], body }),
      after,
    );
  };
  return (
    <Panel title={label}>
      <div className="bb-own-channel">
        <span className="bb-own-icon">
          <Icon size={25} />
        </span>
        <div>
          <strong>
            {row
              ? shown(row.status || (connected ? "connected" : "not_connected"))
              : "Status unavailable"}
          </strong>
          <p>{shown(row?.display_name || row?.phone_number)}</p>
          <p>AI replies: {shown(row?.ai_enabled)}</p>
        </div>
      </div>
      <div className="bb-own-actions">
        <Button
          primary
          disabled={!resource.ready || connected || action.busy}
          onClick={() =>
            change("Start connection", "POST", ["connect"], {}, (result) => {
              if (result?.authorization_url) {
                const url = new URL(result.authorization_url);
                if (url.protocol !== "https:")
                  throw new Error("Invalid authorization URL.");
                window.location.assign(url.href);
              } else resource.reload();
            })
          }
        >
          {id === "website" ? "Enable website chatbot" : "Connect"}
        </Button>
        <Button
          disabled={!resource.ready || !connected || action.busy}
          onClick={() => {
            if (window.confirm(`Disconnect ${label}?`))
              change("Disconnect channel", "POST", ["disconnect"], {});
          }}
        >
          Disconnect
        </Button>
        <Button
          disabled={!resource.ready || !connected || action.busy}
          onClick={() =>
            change("Update automation", "PATCH", [], {
              ai_enabled: row?.ai_enabled !== true,
            })
          }
        >
          {row?.ai_enabled === true ? "Disable AI" : "Enable AI"}
        </Button>
        <Button
          disabled={!resource.ready || !connected || action.busy}
          onClick={() => change("Test connection", "POST", ["test"], {})}
        >
          Test
        </Button>
      </div>
      <ErrorText action={action} />
    </Panel>
  );
}
export function AdminBellbeeChannelsPage() {
  const resource = useResource("channels");
  const rows = list(resource.data, "channels");
  return (
    <Page
      title="Bellbee Channels"
      description="Manage only Bellbee's official communication channels."
    >
      <Feedback resource={resource} />
      <div className="bb-own-actions">
        <Button
          onClick={resource.reload}
          disabled={resource.loading || !resource.configured}
        >
          <RefreshCw size={15} /> Refresh
        </Button>
      </div>
      <div className="bb-own-grid">
        {channels.map(([id, label, Icon]) => (
          <ChannelCard
            key={id}
            id={id}
            label={label}
            Icon={Icon}
            row={rows.find(
              (row) => (row.channel || row.platform || row.id) === id,
            )}
            resource={resource}
          />
        ))}
      </div>
      <div className="bb-own-note">
        <Radio size={20} /> Website Chatbot uses the existing public Bellbee
        widget after backend integration. No second widget is created.
      </div>
    </Page>
  );
}
function Conversation({ id, onBack, reload }) {
  const resource = useResource("conversations", [id]),
    action = useAction(),
    [text, setText] = useState("");
  const data = record(resource.data, "conversation");
  const rows = list(resource.data, "messages").length
    ? list(resource.data, "messages")
    : list(data, "messages");
  const human = data.mode === "human";
  const refresh = () => {
    resource.reload();
    reload();
  };
  return (
    <Panel
      title={shown(data.customer_name || data.contact_name || "Conversation")}
    >
      <Button onClick={onBack}>Back to inbox</Button>
      <Feedback resource={resource} />
      <p className="bb-own-muted">
        {shown(data.channel)} · Mode: {shown(data.mode)}
      </p>
      <div className="bb-own-messages">
        {rows.length ? (
          rows.map((row, i) => (
            <div className="bb-own-reply" key={row.id || i}>
              <strong>
                {shown(row.sender_name || row.sender || row.role)}
              </strong>
              <p>{shown(row.text || row.content)}</p>
              <small>{date(row.created_at)}</small>
            </div>
          ))
        ) : (
          <p className="bb-own-empty">
            {resource.ready
              ? "No messages returned."
              : "Message history unavailable."}
          </p>
        )}
      </div>
      <div className="bb-own-actions">
        <Button
          disabled={!resource.ready || action.busy}
          onClick={() =>
            action.run(
              "Update conversation mode",
              () =>
                api.request("conversations", {
                  method: "PATCH",
                  segments: [id, "handover"],
                  body: { mode: human ? "ai" : "human" },
                }),
              refresh,
            )
          }
        >
          {human ? "Resume AI" : "Take over as human"}
        </Button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!resource.ready || action.busy || !text.trim() || !human) return;
          action.run(
            "Send reply",
            () =>
              api.request("conversations", {
                method: "POST",
                segments: [id, "reply"],
                body: { text: text.trim() },
              }),
            () => {
              setText("");
              refresh();
            },
          );
        }}
      >
        <Field
          label="Manual reply"
          name="text"
          type="textarea"
          value={text}
          onChange={setText}
          disabled={!resource.ready || !human || action.busy}
          error={action.fields.text}
          required
        />
        <div className="bb-own-actions">
          <Button
            primary
            type="submit"
            disabled={!resource.ready || !human || !text.trim() || action.busy}
          >
            <Send size={15} /> Send reply
          </Button>
        </div>
      </form>
      <ErrorText action={action} />
    </Panel>
  );
}
export function AdminSupportInboxPage() {
  const [channel, setChannel] = useState(""),
    [selected, setSelected] = useState(null);
  const resource = useResource("conversations", [], { channel });
  const rows = list(resource.data, "conversations");
  return (
    <Page
      title="Support Inbox"
      description="All official Bellbee support conversations, separate from business customers."
    >
      {selected ? (
        <Conversation
          key={selected}
          id={selected}
          onBack={() => setSelected(null)}
          reload={resource.reload}
        />
      ) : (
        <Panel title="Conversations">
          <div className="bb-own-actions">
            <label className="bb-own-field">
              Channel
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="">All channels</option>
                {channels.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button
              onClick={resource.reload}
              disabled={!resource.configured || resource.loading}
            >
              <RefreshCw size={15} /> Refresh
            </Button>
          </div>
          <Feedback resource={resource} />
          <div className="bb-own-table">
            <table>
              <thead>
                <tr>
                  {["Customer", "Channel", "Status", "Updated", "Action"].map(
                    (label) => (
                      <th key={label}>{label}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((row, i) => (
                    <tr key={row.id || i}>
                      <td>
                        {shown(row.customer_name || row.contact_name || row.id)}
                      </td>
                      <td>{shown(row.channel)}</td>
                      <td>{shown(row.status)}</td>
                      <td>{date(row.updated_at)}</td>
                      <td>
                        <Button
                          disabled={!row.id || !resource.ready}
                          onClick={() => setSelected(row.id)}
                        >
                          Open
                        </Button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="bb-own-empty">
                      {resource.ready
                        ? "No conversations yet."
                        : "Conversations will appear when backend data is available."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </Page>
  );
}
export function AdminAutomationPage() {
  return (
    <Page
      title="Support Automation"
      description="Manage automatic replies and handover for official Bellbee support."
    >
      <Settings
        resourceKey="automation"
        wrapper="settings"
        title="Automation settings"
        schema={automationFields}
      />
    </Page>
  );
}
export function AdminAiUsagePage() {
  const resource = useResource("usage");
  const data = record(resource.data, "usage");
  return (
    <Page
      title="Bellbee AI Usage & Reports"
      description="Company support usage, separate from customer AI credits."
    >
      <Panel title="Usage overview">
        <Feedback resource={resource} />
        <Metrics
          entries={[
            ["AI replies", data.ai_replies],
            ["Input tokens", data.input_tokens],
            ["Output tokens", data.output_tokens],
            [
              "Cost",
              data.cost != null ? `${data.currency || ""} ${data.cost}` : null,
            ],
            ["Period", data.period],
            ["Conversations", data.conversations],
          ]}
        />
        <div className="bb-own-actions">
          <Button
            onClick={resource.reload}
            disabled={!resource.configured || resource.loading}
          >
            <BarChart3 size={16} /> Refresh report
          </Button>
        </div>
      </Panel>
    </Page>
  );
}
function AdminDevices() {
  const resource = useResource("devices"),
    action = useAction();
  const { refreshUser } = useAuth();
  return (
    <Panel
      title="Your devices"
      description="Device and IP information is returned by the authenticated backend, not guessed by the browser."
    >
      <Feedback resource={resource} />
      <div className="bb-own-table">
        <table>
          <thead>
            <tr>
              {[
                "Device",
                "Browser / OS",
                "IP address",
                "Last active",
                "Status",
              ].map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list(resource.data, "sessions").map((row, i) => (
              <tr key={row.id || i}>
                <td>{shown(row.device_name)}</td>
                <td>
                  {shown(row.browser)} / {shown(row.os)}
                </td>
                <td>{shown(row.ip_address)}</td>
                <td>{date(row.last_active_at || row.last_active)}</td>
                <td>{row.is_current ? "Current device" : shown(row.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list(resource.data, "sessions").length && (
        <p className="bb-own-muted">
          {resource.ready ? "No devices returned." : "Device data unavailable."}
        </p>
      )}
      <div className="bb-own-actions">
        <Button
          disabled={!resource.ready || action.busy}
          onClick={() => {
            if (
              window.confirm("Sign out all your devices, including this one?")
            )
              action.run(
                "Revoke sessions",
                () => identityApi.revokeAll(),
                async () => {
                  clearStoredSession();
                  await refreshUser(true);
                },
              );
          }}
        >
          Sign out everywhere
        </Button>
      </div>
      <ErrorText action={action} />
    </Panel>
  );
}
function AdminPassword({ user }) {
  const { refreshUser } = useAuth();
  const action = useAction(),
    [values, setValues] = useState({ current: "", next: "", confirm: "" });
  if (!canChangePassword(user)) return null;
  return (
    <Panel title="Change password">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!window.confirm("Change password and sign out all devices?"))
            return;
          action.run(
            "Change password",
            async () => {
              if (values.next.length < 8 || values.next !== values.confirm)
                throw new Error(
                  "Use at least 8 characters and match the confirmation.",
                );
              return identityApi.changePassword(values.current, values.next);
            },
            async () => {
              setValues({ current: "", next: "", confirm: "" });
              clearStoredSession();
              await refreshUser(true);
            },
          );
        }}
      >
        <div className="bb-own-grid">
          {[
            ["current", "Current password"],
            ["next", "New password"],
            ["confirm", "Confirm password"],
          ].map(([key, label]) => (
            <Field
              key={key}
              name={key}
              label={label}
              type="password"
              required
              value={values[key]}
              onChange={(v) => setValues((old) => ({ ...old, [key]: v }))}
              disabled={action.busy}
            />
          ))}
        </div>
        <ErrorText action={action} />
        <div className="bb-own-actions">
          <Button primary type="submit" disabled={action.busy}>
            Change password
          </Button>
        </div>
      </form>
    </Panel>
  );
}
function AdminPhone({ user, refresh }) {
  const action = useAction();
  const [editing, setEditing] = useState(false),
    [phone, setPhone] = useState(""),
    [otp, setOtp] = useState(""),
    [challenge, setChallenge] = useState(null),
    [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((v) => v - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  const send = () =>
    action.run("Request phone OTP", async () => {
      if (!/^\+[1-9]\d{6,14}$/.test(phone.trim()))
        throw new Error(
          "Enter your full international number, including +country code.",
        );
      const value = await identityApi.requestPhone(phone.trim());
      const id = value?.challenge_id ?? value?.challenge?.id;
      if (!id) throw new Error("The server did not return a challenge ID.");
      setChallenge(id);
      setCooldown(60);
    });
  const verify = () =>
    action.run(
      "Verify phone number",
      async () => {
        if (!/^\d{6}$/.test(otp))
          throw new Error("Enter the six-digit verification code.");
        return identityApi.verifyPhone(challenge, otp);
      },
      async () => {
        await refresh();
        setEditing(false);
        setChallenge(null);
        setOtp("");
      },
    );
  return (
    <Panel title="Phone number">
      <p>
        {shown(user?.phone)}{" "}
        {user?.phone_verified === true ? " · Verified" : ""}
      </p>
      {!editing ? (
        <Button
          onClick={() => {
            setEditing(true);
            setPhone(user?.phone || "");
          }}
        >
          Change phone number
        </Button>
      ) : (
        <>
          <Field
            label="New phone (international format)"
            value={phone}
            onChange={setPhone}
            disabled={Boolean(challenge) || action.busy}
          />
          {challenge && (
            <Field
              label="Verification code"
              value={otp}
              onChange={setOtp}
              disabled={action.busy}
            />
          )}
          <ErrorText action={action} />
          <div className="bb-own-actions">
            <Button
              disabled={action.busy}
              onClick={() => {
                setEditing(false);
                setChallenge(null);
                setOtp("");
              }}
            >
              Cancel
            </Button>
            <Button disabled={action.busy || cooldown > 0} onClick={send}>
              {cooldown > 0
                ? `Resend in ${cooldown}s`
                : challenge
                  ? "Resend OTP"
                  : "Send OTP"}
            </Button>
            {challenge && (
              <Button primary disabled={action.busy} onClick={verify}>
                Verify phone
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
export function AdminProfilePage() {
  const { user, refreshIdentity } = useAdminIdentity();
  const action = useAction(),
    pictureAction = useAction();
  const [first, setFirst] = useState(user?.first_name || ""),
    [last, setLast] = useState(user?.last_name || ""),
    [file, setFile] = useState(null);
  const input = useRef(null);
  useEffect(() => {
    setFirst(user?.first_name || "");
    setLast(user?.last_name || "");
  }, [user?.first_name, user?.last_name]);
  const refresh = refreshIdentity;
  return (
    <Page
      title="My Profile"
      description="Manage your administrator identity and security."
    >
      <Panel title="Personal information">
        <div className="bb-own-profile">
          <AdminAvatar user={user} className="bb-own-avatar-large" />
          <div>
            <h3>{identityName(user)}</h3>
            <p className="bb-own-muted">Platform Superadmin</p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action.run(
              "Save profile",
              () => identityApi.saveName(first.trim(), last.trim()),
              refresh,
            );
          }}
        >
          <div className="bb-own-grid">
            <Field
              name="first_name"
              label="First name"
              value={first}
              onChange={setFirst}
              required
              error={action.fields.first_name}
              disabled={action.busy}
            />
            <Field
              name="last_name"
              label="Last name"
              value={last}
              onChange={setLast}
              required
              error={action.fields.last_name}
              disabled={action.busy}
            />
            <Field label="Email (read-only)" value={user?.email} disabled />
            <Field
              label="Role (read-only)"
              value="Platform Superadmin"
              disabled
            />
          </div>
          <ErrorText action={action} />
          <div className="bb-own-actions">
            <Button
              primary
              type="submit"
              disabled={action.busy || !first.trim() || !last.trim()}
            >
              Save changes
            </Button>
          </div>
        </form>
      </Panel>
      <Panel
        title="Profile picture"
        description="The backend chooses external image storage and returns the avatar URL. No localStorage image upload."
      >
        {!api.configured("avatar") && (
          <p className="bb-own-error">Avatar API not configured.</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!file || !api.configured("avatar") || pictureAction.busy)
              return;
            pictureAction.run(
              "Upload picture",
              () => {
                return identityApi.uploadAvatar(file);
              },
              async () => {
                setFile(null);
                if (input.current) input.current.value = "";
                await refresh();
              },
            );
          }}
        >
          <label className="bb-own-field">
            Choose image
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={pictureAction.busy}
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>
          <div className="bb-own-actions">
            <Button
              primary
              type="submit"
              disabled={
                !file || !api.configured("avatar") || pictureAction.busy
              }
            >
              Upload picture
            </Button>
            <Button
              disabled={
                !api.configured("avatar") ||
                pictureAction.busy ||
                user?.avatar_source !== "custom"
              }
              onClick={() => {
                if (window.confirm("Remove your custom profile picture?"))
                  pictureAction.run(
                    "Remove picture",
                    () => identityApi.removeAvatar(),
                    refresh,
                  );
              }}
            >
              Remove picture
            </Button>
          </div>
        </form>
        <ErrorText action={pictureAction} />
      </Panel>
      <AdminPhone user={user} refresh={refresh} />
      <AdminPassword user={user} />
      <AdminDevices />
    </Page>
  );
}
