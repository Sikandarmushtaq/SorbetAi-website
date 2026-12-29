import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AdminChannelOnboarding, { denialMessage } from "./AdminChannelOnboarding";
import { useAdminToast } from "../../components/admin/AdminToastProvider";
import { Modal } from "../../components/dashboard/common/DashboardUI";
import {
  platformWidgets as widgets,
  platformChannels as channels,
} from "../../services/admin/platformCommunication/api";
import "./AdminPlatformCommunication.css";
const label = (v) => String(v ?? "Unknown").replaceAll("_", " ");
const message = (e) =>
  [
    e?.message,
    ...(Array.isArray(e?.errors)
      ? e.errors.map((x) => `${x.field || "Field"}: ${x.message}`)
      : []),
  ]
    .filter(Boolean)
    .join(" · ") || "Request failed.";
const rows = (d) => {
  if (!Array.isArray(d?.items)) throw new Error("Invalid list response.");
  return d.items;
};
function useActions() {
  const toast = useAdminToast(),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState(null);
  const run = useCallback(
    async (fn, success) => {
      if (lock.current) return false;
      lock.current = true;
      setBusy(true);
      setError("");
      try {
        await fn();
        if (success) toast.success(success);
        return true;
      } catch (e) {
        setError(message(e));
        toast.error(message(e));
        return false;
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [toast],
  );
  return {
    busy,
    error,
    run,
    ask: (text, fn, success) => setConfirm({ text, fn, success }),
    dialog: confirm && (
      <Modal
        title="Confirm action"
        description={confirm.text}
        onClose={() => setConfirm(null)}
        footer={
          <>
            <button type="button" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="pc-primary"
              onClick={() => {
                const c = confirm;
                setConfirm(null);
                run(c.fn, c.success);
              }}
            >
              Confirm
            </button>
          </>
        }
      />
    ),
  };
}
function Frame({ title, description, children }) {
  return (
    <div className="pc-page">
      <header>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      <nav className="pc-nav">
        <Link to="/admin/bellbee-channels">Channels</Link>
        <Link to="/admin/website-chat">Website chatbot</Link>
        <Link to="/admin/support-inbox">Support inbox</Link>
        <Link to="/admin/brain">AI Brain</Link>
      </nav>
      {children}
    </div>
  );
}
function ErrorLine({ error }) {
  return error ? (
    <p role="alert" className="pc-error">
      {error}
    </p>
  ) : null;
}
function Field({ name, children }) {
  return (
    <label className="pc-field">
      <span>{name}</span>
      {children}
    </label>
  );
}
const defaults = () => ({
  name: "",
  enabled: false,
  ai_enabled: false,
  domains: [],
  settings: {
    greeting: "Hi! How can we help you today?",
    expected_reply_time: "",
    brand_color: "#10372a",
    quick_replies: [],
    prechat_fields: { name: "required", email: "required", phone: "optional" },
    commerce_enabled: false,
  },
});
function WidgetEditor({ record, onChanged, limitReached }) {
  const a = useActions();
  const [form, setForm] = useState(() =>
    record ? { ...record, settings: { ...record.settings } } : defaults(),
  );
  const [domain, setDomain] = useState("");
  const [embed, setEmbed] = useState("");
  const [quick, setQuick] = useState(
    () => form.settings.quick_replies?.join("\n") || "",
  );
  const [fields, setFields] = useState({});
  const patch = (k, v) => setForm((s) => ({ ...s, [k]: v }));
  const setting = (k, v) =>
    setForm((s) => ({ ...s, settings: { ...s.settings, [k]: v } }));
  const isNew = !record;
  const disconnected = record?.status === "disconnected";
  const save = async (e) => {
    e.preventDefault();
    const q = quick
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
    if (form.enabled && !(isNew ? domain.trim() : record.domains?.length)) {
      setFields({
        domain: "Add an allowed domain before enabling the chatbot.",
      });
      return;
    }
    if (q.length > 20) {
      setFields({ quick_replies: "At most 20 quick replies." });
      return;
    }
    if (form.settings.commerce_enabled && !record?.settings?.commerce_enabled &&
        !window.confirm("Enable commerce? Visitors may place orders or book through AI.")) return;
    setFields({});
    await a.run(
      async () => {
        const body = {
          name: form.name.trim(),
          enabled: form.enabled,
          ai_enabled: form.ai_enabled,
          settings: {
            ...form.settings,
            greeting: form.settings.greeting.trim(),
            expected_reply_time:
              form.settings.expected_reply_time?.trim() || null,
            quick_replies: q,
            commerce_enabled: form.settings.commerce_enabled === true,
          },
        };
        try {
          const d = isNew
            ? await widgets.create({
                ...body,
                domains: domain.trim() ? [domain.trim()] : [],
              })
            : await widgets.update(record.id, record.settings_version, body);
          if (!d?.id)
            throw new Error("Widget ID was not returned. Refresh the list.");
          await onChanged(d.id, d);
        } catch (err) {
          setFields(
            Object.fromEntries(
              (Array.isArray(err.errors) ? err.errors : []).map((x) => [
                String(x.field).split(".").pop(),
                x.message,
              ]),
            ),
          );
          if (err.status === 409 && record) {
            // Load the authoritative settings version. Never replay an old form.
            await onChanged(record.id).catch(() => {});
          }
          throw err;
        }
      },
      isNew
        ? "Widget created. Copy its ID for backend configuration."
        : "Widget settings saved.",
    );
  };
  const change = (fn, success) =>
    a.run(async () => {
      await fn();
      await onChanged(record.id);
    }, success);
  const confirm = (text, fn, success) =>
    a.ask(
      text,
      async () => {
        await fn();
        await onChanged(record.id);
      },
      success,
    );
  return (
    <section className="pc-card">
      <h2>{isNew ? "Create official widget" : record.name}</h2>
      {record && (
        <>
          <p>
            Status: <b>{label(record.status)}</b> · Version{" "}
            {record.settings_version}
          </p>
          <div className="pc-id">
            <span>
              Widget ID: <code>{record.id}</code>
            </span>
            <button
              onClick={() =>
                a.run(
                  () => navigator.clipboard.writeText(record.id),
                  "Widget ID copied.",
                )
              }
            >
              Copy ID
            </button>
          </div>
          {record.public_key && <div className="pc-id"><span>Public key: <code>{record.public_key}</code></span><button type="button" onClick={() => a.run(() => navigator.clipboard.writeText(record.public_key), "Public key copied.")}>Copy key</button></div>}
          {record.install && <div className="pc-muted" role="status">
            <strong>Installation: {label(record.install.state)}</strong>
            {record.install.last_seen_at && <p>Last seen: {new Date(record.install.last_seen_at).toLocaleString()}</p>}
            {record.install.verified_at && <p>Verified: {new Date(record.install.verified_at).toLocaleString()}</p>}
            {record.install.last_refused_origin && <p>Last refused origin: {record.install.last_refused_origin}{record.install.last_refused_at ? ` · ${new Date(record.install.last_refused_at).toLocaleString()}` : ""}</p>}
          </div>}
          {record.key_rotated_at && <p className="pc-muted">Key rotated: {new Date(record.key_rotated_at).toLocaleString()}</p>}
          <p className="pc-muted">
            Send this ID to backend operations for PLATFORM_CHATBOT_WIDGET_ID.
            The official marketing chatbot uses the configured widget ID. For other approved domains, use the embed code below.
          </p>
        </>
      )}
      <form onSubmit={save}>
        <fieldset disabled={a.busy || disconnected || (isNew && limitReached)}>
          <div className="pc-grid">
            <Field name="Widget name">
              <input
                required
                maxLength={120}
                value={form.name}
                onChange={(e) => patch("name", e.target.value)}
              />
              <ErrorLine error={fields.name} />
            </Field>
            {isNew && (
              <Field name="Allowed domain">
                <input
                  maxLength={300}
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  placeholder="your-domain.com"
                />
                <ErrorLine error={fields.domain} />
              </Field>
            )}
            <Field name="Greeting">
              <textarea
                required
                maxLength={300}
                value={form.settings.greeting}
                onChange={(e) => setting("greeting", e.target.value)}
              />
              <ErrorLine error={fields.greeting} />
            </Field>
            <Field name="Expected reply time">
              <input
                maxLength={80}
                value={form.settings.expected_reply_time || ""}
                onChange={(e) => setting("expected_reply_time", e.target.value)}
              />
            </Field>
            <Field name="Brand color">
              <div className="pc-inline">
                <input
                  aria-label="Pick color"
                  type="color"
                  value={
                    /^#[\da-f]{6}$/i.test(form.settings.brand_color)
                      ? form.settings.brand_color
                      : "#10372a"
                  }
                  onChange={(e) => setting("brand_color", e.target.value)}
                />
                <input
                  aria-label="Hex color"
                  required
                  pattern="#[0-9A-Fa-f]{6}"
                  maxLength={7}
                  value={form.settings.brand_color}
                  onChange={(e) => setting("brand_color", e.target.value)}
                />
              </div>
            </Field>
            <Field name="Quick replies (one per line)">
              <textarea
                value={quick}
                onChange={(e) => setQuick(e.target.value)}
              />
              <ErrorLine error={fields.quick_replies} />
            </Field>
            {["name", "email", "phone"].map((k) => (
              <Field key={k} name={`Pre-chat ${k}`}>
                <select
                  value={form.settings.prechat_fields?.[k] || "required"}
                  onChange={(e) =>
                    setting("prechat_fields", {
                      ...form.settings.prechat_fields,
                      [k]: e.target.value,
                    })
                  }
                >
                  {["required", "optional", "off"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
          <div className="pc-inline">
            <label>
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => patch("enabled", e.target.checked)}
              />{" "}
              Enable chatbot
            </label>
            <label>
              <input
                type="checkbox"
                checked={form.ai_enabled}
                onChange={(e) => patch("ai_enabled", e.target.checked)}
              />{" "}
              Enable AI
            </label>
          </div>
          <div className="pc-preview" aria-label="Settings preview">
            <div
              style={{
                background: /^#[0-9a-f]{6}$/i.test(form.settings.brand_color)
                  ? form.settings.brand_color
                  : "#10372a",
                color: "#fff",
              }}
            >
              Website chat preview
            </div>
            <p>{form.settings.greeting}</p>
            <small>{form.settings.expected_reply_time}</small>
            {["name", "email", "phone"]
              .filter((k) => form.settings.prechat_fields?.[k] !== "off")
              .map((k) => (
                <div key={k} className="pc-preview-field">
                  {label(k)} · {form.settings.prechat_fields?.[k] || "required"}
                </div>
              ))}
            <div className="pc-inline">
              {quick
                .split("\n")
                .filter((x) => x.trim())
                .slice(0, 20)
                .map((q, i) => (
                  <span key={i}>{q}</span>
                ))}
            </div>
          </div>
          <label className="pc-field"><span><input type="checkbox" checked={form.settings.commerce_enabled === true} onChange={e => setting("commerce_enabled", e.target.checked)}/> Enable commerce AI tools</span><small>Off by default. Enabling allows visitors to place orders or book via AI.</small></label>
          <button className="pc-primary" type="submit">
            {isNew ? "Create widget" : "Save settings"}
          </button>
        </fieldset>
      </form>
      {record && !disconnected && (
        <>
          <h3>Allowed domains</h3>
          <ul>
            {(record.domains || []).map((d) => (
              <li key={d.id} className="pc-inline">
                {d.hostname}
                <button
                  disabled={a.busy}
                  onClick={() =>
                    confirm(
                      `Remove ${d.hostname}?`,
                      () => widgets.removeDomain(record.id, d.id),
                      "Domain removed.",
                    )
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <form
            className="pc-inline"
            onSubmit={(e) => {
              e.preventDefault();
              change(
                () => widgets.addDomain(record.id, domain.trim()),
                "Domain added.",
              );
            }}
          >
            <input
              aria-label="Allowed domain"
              required
              maxLength={300}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
            />
            <button disabled={a.busy}>Add domain</button>
          </form>
          <h3>Install on another website</h3>
          <p className="pc-muted">Add the website domain first. Paste the generated snippet before the closing body tag on that site.</p>
          <div className="pc-inline">
            <button disabled={a.busy} onClick={() => a.run(async () => {
              const result = await widgets.embed(record.id);
              if (typeof result?.snippet !== "string" || !result.snippet) throw new Error("Embed snippet was not returned.");
              setEmbed(result.snippet);
            })}>Get embed code</button>
            {embed && <button disabled={a.busy} onClick={() => a.run(() => navigator.clipboard.writeText(embed), "Embed copied.")}>Copy code</button>}
          </div>
          {embed && <textarea aria-label="Embed snippet" readOnly value={embed}/>}
          <h3>Widget icon</h3>
          {record.icon_url && (
            <img className="pc-icon" src={record.icon_url} alt="Widget icon" />
          )}
          <input
            aria-label="Upload widget icon"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={a.busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f && (!["image/png", "image/jpeg", "image/webp"].includes(f.type) || f.size > 4 * 1024 * 1024)) {
                a.run(() => { throw new Error("Choose a PNG, JPEG or WebP icon up to 4 MB."); });
                return;
              }
              if (f)
                change(
                  () => widgets.uploadIcon(record.id, f),
                  "Icon uploaded.",
                );
            }}
          />
          <div className="pc-inline">
            <button
              disabled={a.busy || !record.icon_url}
              onClick={() =>
                confirm(
                  "Remove custom icon?",
                  () => widgets.removeIcon(record.id),
                  "Icon removed.",
                )
              }
            >
              Remove icon
            </button>
            <button
              disabled={a.busy}
              onClick={() =>
                confirm(
                  "Rotate public key? Existing visitor sessions are invalidated.",
                  () => widgets.rotate(record.id),
                  "Public key rotated.",
                )
              }
            >
              Rotate key
            </button>
            <button
              disabled={a.busy}
              onClick={() =>
                confirm(
                  "Disconnect this widget? Website chat will stop.",
                  () => widgets.disconnect(record.id, record.settings_version),
                  "Widget disconnected.",
                )
              }
            >
              Disconnect
            </button>
          </div>
        </>
      )}
      {a.busy && <p role="status">Saving…</p>}
      <ErrorLine error={fields.domain} />
      <ErrorLine error={a.error} />
      {a.dialog}
    </section>
  );
}
export function AdminPlatformWidgetsPage() {
  const a = useActions();
  const { run } = a;
  const [list, setList] = useState(null),
    [record, setRecord] = useState(null),
    [creating, setCreating] = useState(false),
    [loading, setLoading] = useState(true),
    [generation, setGeneration] = useState(0);
  const refresh = async (id, confirmed) => {
    if (confirmed) {
      setRecord(confirmed);
      setCreating(false);
      setList((old) =>
        old
          ? {
              ...old,
              items: [
                ...old.items.filter((w) => w.id !== confirmed.id),
                confirmed,
              ],
              widgets_used: old.items.some((w) => w.id === confirmed.id)
                ? old.widgets_used
                : old.widgets_used + 1,
            }
          : old,
      );
      setGeneration((x) => x + 1);
    }
    const data = await widgets.list();
    rows(data);
    setList(data);
    if (id) {
      setRecord(await widgets.get(id));
      setCreating(false);
    }
    setGeneration((x) => x + 1);
  };
  useEffect(() => {
    let active = true;
    widgets
      .list()
      .then((d) => {
        if (active) {
          rows(d);
          setList(d);
        }
      })
      .catch((e) => {
        if (active) run(() => Promise.reject(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [run]);
  return (
    <Frame
      title="Official website chatbot"
      description="Manage the platform widget used by Bellbee's existing website chatbot."
    >
      <div className="pc-card">
        <div className="pc-inline">
          <h2>
            Widgets {list && `${list.widgets_used} / ${list.widget_limit}`}
          </h2>
          <button
            disabled={a.busy}
            onClick={() => a.run(() => refresh(record?.id))}
          >
            Refresh
          </button>
          <button
            className="pc-primary"
            disabled={!list || list.widgets_used >= list.widget_limit || a.busy}
            onClick={() => {
              setRecord(null);
              setCreating(true);
              setGeneration((x) => x + 1);
            }}
          >
            Create widget
          </button>
        </div>
        {loading && <p>Loading widgets…</p>}
        <ErrorLine error={a.error} />
        {list?.items.map((w) => (
          <div key={w.id} className="pc-listrow">
            <div>
              <b>{w.name}</b>
              <small>
                {label(w.status)} · AI {w.ai_enabled ? "on" : "off"}
              </small>
              <code>{w.id}</code>
            </div>
            <button
              onClick={() =>
                a.run(
                  () => navigator.clipboard.writeText(w.id),
                  "Widget ID copied.",
                )
              }
            >
              Copy ID
            </button>
            <button
              disabled={a.busy}
              onClick={() =>
                a.run(async () => {
                  setRecord(await widgets.get(w.id));
                  setCreating(false);
                  setGeneration((x) => x + 1);
                })
              }
            >
              Manage
            </button>
          </div>
        ))}
        {list && !list.items.length && <p>No platform widgets yet.</p>}
      </div>
      {(record || creating) && (
        <WidgetEditor
          key={generation}
          record={record}
          onChanged={refresh}
          limitReached={list?.widgets_used >= list?.widget_limit}
        />
      )}
    </Frame>
  );
}
export function AdminPlatformChannelsPage() {
  const a = useActions();
  const { run } = a;
  const [params, setParams] = useSearchParams();
  const returnedId = params.get("attempt_id");
  const denial = params.get("oauth") === "denied" ? denialMessage(params.get("reason")) : "";
  const toast = useAdminToast();
  useEffect(() => { if (denial && !returnedId) toast.error("Meta authorization failed", denial); }, [denial, returnedId, toast]);
  const dismissReturn = () => setParams({}, { replace: true });
  const [summary, setSummary] = useState(null),
    [data, setData] = useState(null),
    [mode, setMode] = useState("endpoints"),
    [type, setType] = useState(""),
    [status, setStatus] = useState(""),
    [connectionFilter, setConnectionFilter] = useState(""),
    [selected, setSelected] = useState(null),
    [templates, setTemplates] = useState(null),
    [disconnectPending, setDisconnectPending] = useState(null);
  const refreshSummary = useCallback(async () => {
    try { const next = await channels.summary(); setSummary(next); }
    catch (e) { setSummary(null); }
  }, []);
  const load = useCallback(
    async (cursor, append = false) => {
      const [s, d] = await Promise.all([
        channels.summary(),
        channels[mode]({ channel_type: type, status, cursor, limit: 25, ...(mode === "endpoints" && connectionFilter ? { connection_id: connectionFilter } : {}) }),
      ]);
      rows(d);
      setSummary(s);
      setData((old) =>
        append ? { ...d, items: [...old.items, ...d.items] } : d,
      );
    },
    [mode, type, status, connectionFilter],
  );
  useEffect(() => {
    setSelected(null);
    setTemplates(null);
    setDisconnectPending(null);
    setData(null);
    run(() => load());
  }, [load, run]);
  const detail = async (id) => {
    setSelected(
      await (mode === "endpoints"
        ? channels.endpoint(id)
        : channels.connection(id)),
    );
    setTemplates(null);
  };
  const mutate = async (fn) => {
    try {
      await fn();
    } catch (e) {
      if (e.status === 409)
        try {
          await detail(selected.id);
          await load();
        } catch {
          /* Preserve the original mutation error if refresh fails. */
        }
      throw e;
    }
    await detail(selected.id);
    await load();
  };
  const selectedId = selected?.id;
  useEffect(() => {
    if (!disconnectPending || selectedId !== disconnectPending) return;
    let active = true,
      timer,
      attempts = 0;
    const poll = async () => {
      try {
        const next = await (mode === "endpoints"
          ? channels.endpoint(disconnectPending)
          : channels.connection(disconnectPending));
        if (!active) return;
        setSelected(next);
        if (["disconnected", "failed", "revoked"].includes(next.status)) {
          setDisconnectPending(null);
          await load();
          return;
        }
      } catch (e) {
        if (!active) return;
      }
      if (active && ++attempts < 30) timer = setTimeout(poll, 4000);
    };
    timer = setTimeout(poll, 4000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [disconnectPending, selectedId, mode, load]);
  return (
    <Frame
      title="Platform channels"
      description="Connect and manage the platform’s official communication channels."
    >
      {denial && !returnedId && <div className="pc-error" role="alert">{denial} <button onClick={dismissReturn}>Dismiss</button></div>}
      <div className="pc-grid">
        {["whatsapp", "messenger", "instagram"].map(type => (
          <AdminChannelOnboarding key={type} type={type}
            channel={summary?.channels?.find(item => item.channel_type === type)}
            refreshSummary={refreshSummary}
            returnId={type === "instagram" ? returnedId : null}
            denial={type === "instagram" && returnedId ? denial : ""}
            onDismissReturn={dismissReturn}/>
        ))}
      </div>
      <section className="pc-card">
        <div className="pc-inline">
          <select
            disabled={a.busy}
            aria-label="Resource"
            value={mode}
            onChange={(e) => {
              setStatus("");
              setMode(e.target.value);
            }}
          >
            <option value="endpoints">Endpoints</option>
            <option value="connections">Connections</option>
          </select>
          <select
            disabled={a.busy}
            aria-label="Channel"
            value={type}
            onChange={(e) => { setType(e.target.value); setConnectionFilter(""); }}
          >
            <option value="">All channels</option>
            <option value="webchat">Website chat</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="messenger">Messenger</option>
            <option value="instagram">Instagram</option>
          </select>
          <select
            disabled={a.busy}
            aria-label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            {(mode === "endpoints"
              ? ["pending", "active", "disabled", "disconnected"]
              : [
                  "pending_setup",
                  "connected",
                  "degraded",
                  "revoked",
                  "suspended",
                  "disconnecting",
                  "disconnected",
                  "failed",
                ]
            ).map((v) => (
              <option key={v} value={v}>
                {label(v)}
              </option>
            ))}
          </select>
          {mode === "endpoints" && <select aria-label="Connection" disabled={a.busy} value={connectionFilter} onChange={e => setConnectionFilter(e.target.value)}>
            <option value="">All connections</option>
            {(summary?.channels || []).flatMap(item => item.connections || []).filter(item => !type || item.channel_type === type).map(item => <option key={item.id} value={item.id}>{item.display_name || item.external_account_id || item.id}</option>)}
          </select>}
          <button disabled={a.busy} onClick={() => a.run(() => load())}>
            Refresh
          </button>
        </div>
        <ErrorLine error={a.error} />
        {a.busy && <p>Loading…</p>}
        {data?.items.map((x) => (
          <div key={x.id} className="pc-listrow">
            <div>
              <b>{x.display_name || x.address_e164 || x.id}</b>
              <small>
                {label(x.channel_type)} · {label(x.status)}
              </small>
            </div>
            <button disabled={a.busy} onClick={() => a.run(() => detail(x.id))}>
              Details
            </button>
          </div>
        ))}
        {data && !data.items.length && <p>No resources found.</p>}
        {data?.next_cursor && (
          <button
            disabled={a.busy}
            onClick={() => a.run(() => load(data.next_cursor, true))}
          >
            Load more
          </button>
        )}
      </section>
      {selected && (
        <section className="pc-card">
          <h2>{selected.display_name || selected.id}</h2>
          <p>
            {label(selected.channel_type)} · {label(selected.status)}
          </p>
          <code>{selected.id}</code>
          <dl className="pc-visitor-details">
            <div><dt>Version</dt><dd>{selected.endpoint_version ?? selected.connection_version ?? "—"}</dd></div>
            <div><dt>Status reason</dt><dd>{selected.status_reason || "—"}</dd></div>
            {mode === "connections" && <div><dt>Webhook</dt><dd>{selected.webhook_subscribed ? "Subscribed" : "Not subscribed"}</dd></div>}
            {mode === "endpoints" && <div><dt>Slot</dt><dd>{selected.slot_allocated ? "Allocated" : "Not allocated"}</dd></div>}
          </dl>
          {mode === "endpoints" && <Link to={`/admin/support-inbox?endpoint_id=${encodeURIComponent(selected.id)}`}>Open endpoint inbox</Link>}
          {mode === "endpoints" ? (
            <>
              <div className="pc-inline">
                {["receive_enabled", "send_enabled"].map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={selected[k] === true}
                      disabled={a.busy || selected.status === "disconnected"}
                      onChange={(e) => {
                        const value = e.target.checked;
                        a.run(
                          () =>
                            mutate(() =>
                              channels.update(
                                selected.id,
                                selected.endpoint_version,
                                { [k]: value },
                              ),
                            ),
                          "Endpoint updated.",
                        );
                      }}
                    />
                    {label(k)}
                  </label>
                ))}
                <button
                  disabled={a.busy || selected.status === "disconnected"}
                  onClick={() =>
                    a.ask(
                      `${selected.ai_enabled ? "Disable" : "Enable"} live AI?`,
                      () =>
                        mutate(() =>
                          channels.ai(
                            selected.id,
                            selected.endpoint_version,
                            !selected.ai_enabled,
                          ),
                        ),
                      "AI control updated.",
                    )
                  }
                >
                  {selected.ai_enabled ? "Disable AI" : "Enable AI"}
                </button>
                <button
                  disabled={
                    a.busy ||
                    selected.status === "disconnected" ||
                    disconnectPending === selected.id
                  }
                  onClick={() =>
                    a.ask(
                      "Disconnect this endpoint?",
                      () =>
                        mutate(async () => {
                          await channels.disconnectEndpoint(
                            selected.id,
                            selected.endpoint_version,
                          );
                          setDisconnectPending(selected.id);
                        }),
                      "Disconnect requested.",
                    )
                  }
                >
                  Disconnect endpoint
                </button>
              </div>
              {selected.channel_type === "whatsapp" && (
                <>
                  <button
                    disabled={a.busy}
                    onClick={() =>
                      a.run(async () =>
                        setTemplates(await channels.templates(selected.id)),
                      )
                    }
                  >
                    Templates
                  </button>
                  <button
                    disabled={a.busy}
                    onClick={() =>
                      a.run(async () =>
                        setTemplates(
                          await channels.templates(selected.id, true),
                        ),
                      )
                    }
                  >
                    Refresh templates
                  </button>
                  {templates && <div className="pc-template-list">{templates.items?.map(item => <div className="pc-listrow" key={item.id}><div><strong>{item.name}</strong><small>{item.language} · {item.category} · {item.status}</small>{item.components?.filter(c => c.type === "BODY").map((c,i) => <p key={i}>{c.text}</p>)}</div></div>)}{!templates.items?.length && <p>No templates available.</p>}</div>}
                </>
              )}
            </>
          ) : (
            <button
              disabled={
                a.busy ||
                ["disconnected", "disconnecting"].includes(selected.status)
              }
              onClick={() =>
                a.ask(
                  "Disconnect this account and its endpoints?",
                  () =>
                    mutate(async () => {
                      await channels.disconnectConnection(
                        selected.id,
                        selected.connection_version,
                      );
                      setDisconnectPending(selected.id);
                    }),
                  "Disconnect requested.",
                )
              }
            >
              Disconnect connection
            </button>
          )}
        </section>
      )}
      {a.dialog}
    </Frame>
  );
}
export { AdminPlatformInboxPage } from "./AdminPlatformInboxPage";