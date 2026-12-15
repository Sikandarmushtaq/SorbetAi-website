import "./AiUsageReport.css";
import { useEffect, useState, useCallback } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import {
  Activity,
  Bot,
  Brain,
  CalendarDays,
  Coins,
  Database,
  FileText,
  MessageSquare,
  RefreshCw,
  Users,
  Zap,
} from "lucide-react";
import { PageHeader, StatCard, Panel, Modal } from "./DashboardUI";

const FEATURES = [
  ["live_reply", "Live replies"],
  ["sandbox_reply", "Test AI"],
  ["brain_assistant", "Brain Assistant"],
  ["conversation_summary", "Conversation summaries"],
  ["knowledge_ingest", "Knowledge processing"],
  ["knowledge_try", "Try a question"],
];
const CHANNELS = [
  ["whatsapp", "WhatsApp"],
  ["webchat", "Web chat"],
  ["sandbox", "Test AI"],
  ["messenger", "Messenger"],
  ["instagram", "Instagram"],
];
const RESULTS = [
  ["success", "Success"],
  ["failed", "Failed"],
  ["blocked", "Blocked"],
];
const TABS = [
  ["feature", "By Feature"],
  ["channel", "By Channel"],
  ["workspace", "Top Workspaces"],
  ["model", "By Model"],
  ["operation", "By Operation"],
];
const RANGES = [
  ["today", "Today"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["custom", "Custom"],
];
const PRIVACY =
  "Raw prompts and user content are not displayed for security and compliance reasons.";
const fmt = (value) => (value == null ? "—" : Number(value).toLocaleString());
const tokens = (value) =>
  value == null
    ? "—"
    : Number(value) >= 10000
      ? new Intl.NumberFormat("en", {
          notation: "compact",
          maximumFractionDigits: 1,
        }).format(value)
      : fmt(value);
const time = (value) =>
  value == null
    ? "—"
    : new Date(value).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
const latency = (value) =>
  value == null
    ? "—"
    : value < 1000
      ? `${fmt(value)} ms`
      : `${(value / 1000).toFixed(1)}s`;
const percent = (value) =>
  value == null ? "—" : `${(Number(value) * 100).toFixed(1)}%`;
function cost(value) {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "$0.00";
  if (n > 0 && n < 0.01) return "<$0.01";
  return n >= 1
    ? n.toLocaleString("en-US", { style: "currency", currency: "USD" })
    : `$${n.toPrecision(3)}`;
}
const Money = ({ value }) => (
  <span title={value == null ? undefined : `${value} USD`}>{cost(value)}</span>
);
function dayNow(zone) {
  try {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    return ["year", "month", "day"]
      .map((k) => parts.find((p) => p.type === k).value)
      .join("-");
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
function validateRange(from, to, zone, checkFuture = true) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(from || "") ||
    !/^\d{4}-\d{2}-\d{2}$/.test(to || "")
  )
    return "Both dates are required.";
  const a = Date.parse(`${from}T00:00:00Z`),
    b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return "Select valid dates.";
  if (a > b) return "From must not be after To.";
  if ((b - a) / 86400000 + 1 > 366) return "Select at most 366 days.";
  if (checkFuture && to > dayNow(zone))
    return "Dates must not be in the future.";
  return "";
}
function requireShape(data, test) {
  if (!test(data))
    throw new Error("The backend returned an unexpected AI usage response.");
  return data;
}
function useRead(loader, enabled = true) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({
    loading: true,
    data: null,
    error: null,
    loader: null,
    revision: -1,
  });
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    let active = true;
    setState({ loading: true, data: null, error: null, loader, revision });
    Promise.resolve()
      .then(() => loader(controller.signal))
      .then((data) => {
        if (active)
          setState({ loading: false, data, error: null, loader, revision });
      })
      .catch((error) => {
        if (active)
          setState({ loading: false, data: null, error, loader, revision });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [loader, enabled, revision]);
  if (!enabled) return { loading: false, data: null, error: null, reload };
  if (state.loader !== loader || state.revision !== revision)
    return { loading: true, data: null, error: null, reload };
  return { ...state, reload };
}
function errorText(error) {
  const messages = {
    AI_USAGE_503_UNAVAILABLE: "AI usage reports are not available right now.",
    AI_USAGE_404_LOG: "This record is no longer available.",
    AI_USAGE_404_WORKSPACE: "Workspace not found.",
    AUTH_403: "Only the workspace owner can see AI usage.",
  };
  return (
    messages[error?.code] || error?.message || "Unable to load this report."
  );
}
function Section({ title, children, resource, empty, className = "" }) {
  return (
    <Panel className={`au-section ${className}`}>
      {title && <h2>{title}</h2>}
      {resource?.loading ? (
        <div
          className="au-skeleton"
          role="status"
          aria-label={`Loading ${title || "report"}`}
        >
          <i />
          <i />
          <i />
        </div>
      ) : resource?.error ? (
        <div className="au-error" role="alert">
          <p>{errorText(resource.error)}</p>
          <button type="button" className="au-button" onClick={resource.reload}>
            Retry
          </button>
        </div>
      ) : empty ? (
        <p className="au-muted">{empty}</p>
      ) : (
        children
      )}
    </Panel>
  );
}
function Badge({ value }) {
  const labels = {
    success: "Success",
    failed: "Failed",
    timeout: "Timeout",
    blocked: "Blocked",
    healthy: "Healthy",
    degraded: "Degraded",
    incident: "Incident",
    high: "High",
    medium: "Medium",
    error: "Error",
  };
  return (
    <span
      className={`au-badge ${["success", "healthy"].includes(value) ? "good" : ["blocked", "degraded", "medium"].includes(value) ? "warn" : ["failed", "timeout", "incident", "high", "error"].includes(value) ? "bad" : ""}`}
    >
      {labels[value] || value || "—"}
    </span>
  );
}
function Delta({ current, previous }) {
  if (previous == null || current == null) return null;
  if (Number(previous) === 0)
    return Number(current) === 0 ? null : <span>New</span>;
  const n = ((Number(current) - Number(previous)) / Number(previous)) * 100;
  return (
    <span>
      {n > 0 ? "+" : ""}
      {n.toFixed(1)}% vs previous period
    </span>
  );
}
function Chart({ daily = [], admin }) {
  if (!daily.length)
    return <p className="au-muted">No daily data in this period.</p>;
  const max = Math.max(1, ...daily.map((d) => Number(d.requests) || 0));
  const other = (d) => Number(admin ? d.cost_usd : d.tokens) || 0;
  const maxOther = Math.max(0, ...daily.map(other));
  const w = Math.max(320, daily.length * 24),
    h = 150,
    step = w / daily.length;
  const points = daily
    .map(
      (d, i) =>
        `${i * step + step / 2},${h - 5 - (maxOther ? (other(d) / maxOther) * 125 : 0)}`,
    )
    .join(" ");
  return (
    <>
      <div className="au-chart-key">
        <span>
          <i /> AI requests
        </span>
        <span>
          <i /> {admin ? "Estimated cost (USD)" : "Tokens"} · separate scale
        </span>
      </div>
      <div className="au-chart-scroll">
        <svg
          role="img"
          aria-label="Daily AI requests and usage"
          viewBox={`0 0 ${w} 180`}
          style={{ minWidth: Math.min(w, 9000) }}
        >
          {[0, 1, 2, 3].map((i) => (
            <line
              key={i}
              x1="0"
              x2={w}
              y1={20 + i * 42}
              y2={20 + i * 42}
              stroke="#10372a"
              strokeOpacity=".10"
            />
          ))}
          {daily.map((d, i) => {
            const size = ((Number(d.requests) || 0) / max) * 125;
            return (
              <g key={d.date}>
                <rect
                  x={i * step + step * 0.2}
                  y={h - 5 - size}
                  width={step * 0.6}
                  height={size}
                  rx="3"
                  fill="#10372a"
                >
                  <title>
                    {d.date}: {fmt(d.requests)} AI requests;{" "}
                    {admin ? cost(d.cost_usd) : `${fmt(d.tokens)} tokens`}
                  </title>
                </rect>
                {(daily.length <= 12 ||
                  i === 0 ||
                  i === daily.length - 1 ||
                  i % Math.ceil(daily.length / 10) === 0) && (
                  <text
                    x={i * step + step / 2}
                    y="167"
                    fontSize="9"
                    fill="currentColor"
                    textAnchor="middle"
                  >
                    {d.date.slice(5)}
                  </text>
                )}
              </g>
            );
          })}
          <polyline
            points={points}
            fill="none"
            stroke="#ff7a59"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
    </>
  );
}
function Pagination({ data, page, size, onPage }) {
  if (!data) return null;
  const pages = Math.max(1, Math.ceil(Number(data.total || 0) / size));
  return (
    <div className="au-pagination">
      <span>
        {fmt(data.total)} records · Page {page} of {pages}
      </span>
      <button
        type="button"
        className="au-button"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </button>
      <button
        type="button"
        className="au-button"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
function SelectFilter({ label, options, value, onChange, empty = "All" }) {
  return (
    <label className="au-field">
      <span>{label}</span>
      <select value={value || ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">{empty}</option>
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
function WorkspaceName({ workspace, onClick }) {
  if (!workspace) return "—";
  return (
    <>
      {workspace.id && onClick ? (
        <button
          type="button"
          className="au-link"
          onClick={() => onClick(workspace.id)}
        >
          {workspace.name || "Deleted workspace"}
        </button>
      ) : (
        workspace.name || "Deleted workspace"
      )}
      {workspace.archived && <small className="au-archived"> (deleted)</small>}
    </>
  );
}
function CallTable({ rows, openDetail, openWorkspace }) {
  return (
    <div className="au-table-wrap">
      <table className="au-table">
        <thead>
          <tr>
            {[
              "Time",
              "Workspace",
              "Operation",
              "Attempt",
              "Model",
              "Input",
              "Cached",
              "Output",
              "Reasoning",
              "Cost",
              "Latency",
              "Outcome",
              "Error",
              "Details",
            ].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id || i}>
              <td>{time(r.created_at)}</td>
              <td>
                <WorkspaceName
                  workspace={r.workspace}
                  onClick={openWorkspace}
                />
              </td>
              <td>{r.operation}</td>
              <td>{fmt(r.attempt_number)}</td>
              <td>{r.model || "—"}</td>
              <td>{fmt(r.input_tokens)}</td>
              <td>{fmt(r.cached_input_tokens)}</td>
              <td>{fmt(r.output_tokens)}</td>
              <td>{fmt(r.reasoning_tokens)}</td>
              <td>
                <Money value={r.cost_usd} />
              </td>
              <td>{latency(r.latency_ms)}</td>
              <td>
                <Badge value={r.outcome} />
              </td>
              <td>{r.error_code || "—"}</td>
              <td>
                {r.group_id && openDetail ? (
                  <button
                    type="button"
                    className="au-link"
                    onClick={() => openDetail(r.group_id)}
                  >
                    View request
                  </button>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function DetailDrawer({
  api,
  admin,
  id,
  close,
  onConversation,
  onMissing,
  onForbidden,
}) {
  const load = useCallback(
    async (signal) =>
      requireShape(await api.detail(id, signal), (d) => d && d.group_id === id),
    [api, id],
  );
  const resource = useRead(load);
  useEffect(() => {
    if (resource.error?.code === "AI_USAGE_404_LOG") onMissing();
    else if (
      resource.error?.status === 403 ||
      ["SUPERADMIN_403", "AUTH_403"].includes(resource.error?.code)
    )
      onForbidden();
  }, [resource.error, onMissing, onForbidden]);
  const d = resource.data;
  const yn = (value) => (value == null ? "—" : value ? "Yes" : "No");
  const fields = d
    ? [
        ["Feature used", d.feature_label],
        ...(admin
          ? [["Workspace", <WorkspaceName workspace={d.workspace} />]]
          : []),
        ["Channel", d.channel_label],
        ["Who", d.actor?.name],
        ["Result", <Badge value={d.result} />],
        ["Timestamp", time(d.started_at)],
        ["Duration", latency(d.latency_ms)],
        ["Rounds", fmt(d.rounds)],
        ["Retry count", fmt(d.retries)],
        [
          admin ? "Safeguard triggered" : "Answer checked and corrected",
          yn(d.safeguard_triggered),
        ],
        ["Tokens", fmt(d.tokens)],
        ...(admin
          ? [
              ["Estimated cost", <Money value={d.cost_usd} />],
              ["Models", d.models?.join(", ")],
              ["Pricing versions", d.pricing_versions?.join(", ")],
              ["Provider request IDs", d.provider_request_ids?.join(", ")],
            ]
          : [["Calls", fmt(d.calls)]]),
      ]
    : [];
  return (
    <Modal
      title="AI request details"
      description="Summary and execution information"
      onClose={close}
      footer={
        <button type="button" className="au-button" onClick={close}>
          Close
        </button>
      }
    >
      <div className="au-report au-detail">
        <Section resource={resource}>
          {d && (
            <>
              <dl className="au-detail-grid">
                {fields.map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
              {admin && d.conversation_id && (
                <button
                  type="button"
                  className="au-link"
                  onClick={() => onConversation(d.conversation_id)}
                >
                  Show this conversation’s AI requests
                </button>
              )}
              {admin && (
                <>
                  <h3>Provider calls</h3>
                  {Array.isArray(d.calls) && d.calls.length ? (
                    <CallTable rows={d.calls} />
                  ) : (
                    <p className="au-muted">No provider calls.</p>
                  )}
                </>
              )}
            </>
          )}
          <p className="au-privacy">{PRIVACY}</p>
        </Section>
      </div>
    </Modal>
  );
}

export default function AiUsageReport({ api, admin = false }) {
  const [params, setParams] = useSearchParams();
  const [detailId, setDetailId] = useState(null);
  const [notice, setNotice] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);
  const change = useCallback(
    (changes) =>
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          Object.entries(changes).forEach(([k, v]) =>
            v == null || v === "" ? next.delete(k) : next.set(k, String(v)),
          );
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const range = RANGES.some(([k]) => k === params.get("range"))
    ? params.get("range")
    : "30d";
  const from = params.get("from") || "",
    to = params.get("to") || "";
  const workspace = admin ? params.get("workspace") || "" : "";
  const by = (workspace || !admin ? TABS.slice(0, 2) : TABS).some(
    ([k]) => k === params.get("by"),
  )
    ? params.get("by")
    : "feature";
  const page = Math.max(1, parseInt(params.get("page"), 10) || 1);
  const bp = Math.max(1, parseInt(params.get("breakdown_page"), 10) || 1);
  const size = [20, 50, 100].includes(Number(params.get("page_size")))
    ? Number(params.get("page_size"))
    : 20;
  const feature = FEATURES.some(([key]) => key === params.get("feature"))
    ? params.get("feature")
    : "";
  const channel = CHANNELS.some(([key]) => key === params.get("channel"))
    ? params.get("channel")
    : "";
  const result = (admin ? [...RESULTS, ["timeout", "Timeout"]] : RESULTS).some(
    ([key]) => key === params.get("result"),
  )
    ? params.get("result")
    : "";
  const conversation = admin ? params.get("conversation_id") || "" : "";
  const raw = admin && params.get("view") === "calls";
  const q = admin ? (params.get("q") || "").slice(0, 100) : "";
  const [search, setSearch] = useState(q);
  useEffect(() => {
    setSearch(q);
  }, [q]);
  useEffect(() => {
    if (!admin || search === q) return undefined;
    const timer = setTimeout(() => change({ q: search.trim(), page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [admin, search, q, change]);
  const [draftRange, setDraftRange] = useState(range);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [rangeError, setRangeError] = useState("");
  useEffect(() => {
    setDraftRange(range);
    setDraftFrom(from);
    setDraftTo(to);
    setRangeError("");
  }, [range, from, to]);
  const query = useCallback(
    () => (range === "custom" ? { range, from, to } : { range }),
    [range, from, to],
  );
  // For deep links, check syntax/length before making a request; backend validates the actual timezone.
  const valid = range !== "custom" || !validateRange(from, to, "UTC", admin);
  const loadOverview = useCallback(
    async (signal) => {
      const data = workspace
        ? await api.workspace(workspace, query(), signal)
        : await api.overview(query(), signal);
      return requireShape(data, (d) => {
        const v = workspace ? d?.overview : d;
        return (
          v?.range &&
          v?.results &&
          Array.isArray(v.daily) &&
          (admin
            ? v.kpis &&
              v.cost &&
              (!workspace ||
                (Array.isArray(d.features?.rows) &&
                  Array.isArray(d.channels?.rows)))
            : typeof v.requests === "number")
        );
      });
    },
    [api, workspace, query, admin],
  );
  const loadBreakdown = useCallback(
    async (signal) =>
      requireShape(
        await api.breakdown(
          {
            ...query(),
            by,
            ...(admin && by === "workspace" ? { page: bp, page_size: 20 } : {}),
          },
          signal,
        ),
        (d) => Array.isArray(d?.rows),
      ),
    [api, query, by, admin, bp],
  );
  const loadAnomalies = useCallback(
    async (signal) =>
      requireShape(
        await api.anomalies(signal),
        (d) =>
          Array.isArray(d) ||
          Array.isArray(d?.items) ||
          Array.isArray(d?.anomalies),
      ),
    [api],
  );
  const loadLogs = useCallback(
    async (signal) =>
      requireShape(
        await api.logs(
          {
            ...query(),
            page,
            page_size: size,
            feature,
            channel,
            result,
            ...(admin
              ? {
                  q,
                  view: raw ? "calls" : undefined,
                  workspace_id: workspace,
                  conversation_id: conversation,
                }
              : {}),
          },
          signal,
        ),
        (d) => Array.isArray(d?.items) && typeof d.total === "number",
      ),
    [
      api,
      query,
      page,
      size,
      feature,
      channel,
      result,
      admin,
      q,
      raw,
      workspace,
      conversation,
    ],
  );
  const overview = useRead(loadOverview, valid && !accessDenied);
  const breakdown = useRead(
    loadBreakdown,
    valid && !workspace && !accessDenied,
  );
  const anomalies = useRead(
    loadAnomalies,
    admin && !workspace && !accessDenied,
  );
  const logs = useRead(loadLogs, valid && !accessDenied);
  const forbidden = [
    overview.error,
    breakdown.error,
    logs.error,
    anomalies.error,
  ].some(
    (e) =>
      e?.status === 403 || ["SUPERADMIN_403", "AUTH_403"].includes(e?.code),
  );
  useEffect(() => {
    if (forbidden) setAccessDenied(true);
  }, [forbidden]);
  const o = workspace ? overview.data?.overview : overview.data;
  const zone = admin ? "UTC" : o?.range?.timezone;
  const b = workspace
    ? overview.data?.[by === "feature" ? "features" : "channels"]
    : breakdown.data;
  const rows = b?.rows || [];
  const logRows = logs.data?.items || [];
  const anomalyRows = Array.isArray(anomalies.data)
    ? anomalies.data
    : anomalies.data?.items || anomalies.data?.anomalies || [];
  const k = admin ? o?.kpis : o;
  const previous = o?.previous;
  const refresh = () => {
    overview.reload();
    breakdown.reload();
    logs.reload();
    if (admin && !workspace) anomalies.reload();
  };
  const filter = (key, value) => change({ [key]: value, page: 1 });
  const openWorkspace = (id) => {
    setDetailId(null);
    change({
      workspace: id,
      by: "feature",
      breakdown_page: 1,
      page: 1,
      conversation_id: "",
      q: "",
      feature: "",
      channel: "",
      result: "",
      view: "",
    });
  };
  const closeDetail = useCallback(() => setDetailId(null), []);
  const missingDetail = useCallback(() => {
    setDetailId(null);
    setNotice("This record is no longer available.");
  }, []);
  const denyDetail = useCallback(() => {
    setDetailId(null);
    setAccessDenied(true);
  }, []);
  const setRange = (value) => {
    setDraftRange(value);
    setRangeError("");
    if (value !== "custom")
      change({ range: value, from: "", to: "", page: 1, breakdown_page: 1 });
  };
  const applyRange = () => {
    const err = validateRange(draftFrom, draftTo, zone);
    setRangeError(err);
    if (!err)
      change({
        range: "custom",
        from: draftFrom,
        to: draftTo,
        page: 1,
        breakdown_page: 1,
      });
  };
  const rangeApiError = [overview.error, breakdown.error, logs.error].find(
    (e) => e?.code === "AI_USAGE_422_RANGE",
  );
  const workspaceMissing = overview.error?.code === "AI_USAGE_404_WORKSPACE";
  const header = (
    <PageHeader
      eyebrow={admin ? "PLATFORM CONTROL CENTER" : "INSIGHTS"}
      title={
        workspace ? o?.workspace?.name || "Workspace AI Usage" : "AI Usage"
      }
      description={
        admin
          ? "Monitor AI activity, cost impact, and system health across the platform. All dates in UTC."
          : `Your AI assistant’s activity.${zone ? ` Times in ${zone}.` : ""}`
      }
      actions={
        <button type="button" className="au-button" onClick={refresh}>
          <RefreshCw size={16} /> Refresh
        </button>
      }
    />
  );
  if (workspaceMissing)
    return (
      <div className="au-report">
        {header}
        <Panel>
          <p role="alert">Workspace not found.</p>
          <button
            type="button"
            className="au-button"
            onClick={() =>
              change({
                workspace: "",
                by: "feature",
                page: 1,
                breakdown_page: 1,
              })
            }
          >
            Back to platform usage
          </button>
        </Panel>
      </div>
    );
  if (accessDenied || forbidden)
    return admin ? (
      <Navigate to="/dashboard" replace />
    ) : (
      <div className="au-report">
        {header}
        <Panel>
          <p>Only the workspace owner can see AI usage.</p>
        </Panel>
      </div>
    );
  const metrics = admin
    ? [
        ["Total AI Requests", "requests", Activity],
        ["Active AI Features", "active_features", Brain],
        ["Active Workspaces", "active_workspaces", Users],
        ["Estimated Cost", "cost_usd", Coins],
        ["Tokens", "tokens", Database],
        ["Provider Calls", "provider_calls", Zap],
        ["Conversations Served", "conversations_served", MessageSquare],
      ]
    : [
        ["AI Requests", "requests", Activity],
        ["Customer Replies", "live_replies", MessageSquare],
        ["Conversations Served", "conversations_served", Users],
        ["Test AI", "sandbox_tests", Bot],
        ["Brain Assistant", "assistant_chats", Brain],
        ["Documents Processed", "documents_processed", FileText],
        ["Tokens", "tokens", Database],
      ];
  return (
    <div className={`au-report ${admin ? "au-admin" : ""}`}>
      {header}
      {workspace && (
        <div className="au-toolbar">
          <button
            type="button"
            className="au-link"
            onClick={() =>
              change({
                workspace: "",
                by: "feature",
                page: 1,
                breakdown_page: 1,
                conversation_id: "",
                q: "",
                feature: "",
                channel: "",
                result: "",
                view: "",
              })
            }
          >
            ← Back to platform usage
          </button>
          {o?.workspace?.archived && (
            <span className="au-archived">Deleted workspace</span>
          )}
        </div>
      )}
      <div className="au-toolbar au-range">
        <label className="au-field">
          <span>
            <CalendarDays size={14} /> Date range
          </span>
          <select value={draftRange} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {draftRange === "custom" && (
          <>
            <label className="au-field">
              <span>From</span>
              <input
                type="date"
                value={draftFrom}
                max={dayNow(zone)}
                onChange={(e) => setDraftFrom(e.target.value)}
              />
            </label>
            <label className="au-field">
              <span>To</span>
              <input
                type="date"
                value={draftTo}
                max={dayNow(zone)}
                onChange={(e) => setDraftTo(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="au-button au-primary"
              onClick={applyRange}
            >
              Apply
            </button>
          </>
        )}
        {o?.range && (
          <span className="au-muted">
            {o.range.from_date} — {o.range.to_date}
          </span>
        )}
        {admin &&
          !workspace &&
          o?.health &&
          (o.health.status === "healthy" ? (
            <span className="au-badge good">Operational</span>
          ) : (
            <Badge value={o.health.status} />
          ))}
      </div>
      {(rangeError || !valid || rangeApiError) && (
        <p className="au-error" role="alert">
          {rangeError ||
            (!valid
              ? "Select a valid custom range."
              : errorText(rangeApiError))}
        </p>
      )}
      {notice && (
        <div role="status" className="au-error">
          {notice}{" "}
          <button
            type="button"
            className="au-link"
            onClick={() => setNotice("")}
          >
            Dismiss
          </button>
        </div>
      )}
      {!valid ? (
        <Panel>
          <p>Apply a valid date range to load AI usage.</p>
        </Panel>
      ) : (
        <>
          <Section resource={overview} title="Usage overview">
            {k && (
              <>
                <div className="au-metrics">
                  {metrics.map(([label, key, Icon], i) => (
                    <StatCard
                      key={key}
                      label={label}
                      icon={Icon}
                      accent={["green", "coral", "lavender", "yellow"][i % 4]}
                      value={
                        key === "cost_usd" ? (
                          <Money value={k[key]} />
                        ) : key === "tokens" ? (
                          tokens(k[key])
                        ) : (
                          fmt(k[key])
                        )
                      }
                      note={
                        admin && key !== "active_features" ? (
                          <Delta current={k[key]} previous={previous?.[key]} />
                        ) : key === "active_features" ? (
                          "of 6 features"
                        ) : undefined
                      }
                    />
                  ))}
                  {admin && !workspace && o?.health && (
                    <StatCard
                      label="Current AI Status"
                      value={<Badge value={o.health.status} />}
                      icon={Activity}
                      accent="green"
                      note={`Last ${o.health.window_minutes} minutes`}
                    />
                  )}
                </div>
                <div className="au-results">
                  {Object.entries(o.results || {})
                    .filter(([key]) => admin || key !== "timeout")
                    .map(([key, value]) => (
                      <span key={key}>
                        <Badge value={key} /> {fmt(value)}
                        {key === "blocked" ? " by daily limit" : ""}
                      </span>
                    ))}
                </div>
                {!admin && o.results?.blocked > 0 && (
                  <p className="au-muted">
                    Some requests were blocked because the daily AI limit was
                    reached.
                  </p>
                )}
                <h3>Daily AI activity</h3>
                <Chart daily={o.daily} admin={admin} />
              </>
            )}
          </Section>
          {admin && (
            <div className="au-two">
              <Section title="Estimated Monthly AI Cost" resource={overview}>
                {o?.cost && (
                  <>
                    <p className="au-muted">
                      Costs are estimates based on current usage.
                    </p>
                    <strong className="au-large">
                      <Money value={o.cost.month_to_date_usd} />
                    </strong>
                    <p>
                      Month to date · Projected for the month:{" "}
                      <Money value={o.cost.projected_month_usd} />
                    </p>
                    <p className="au-muted">
                      Prices: {o.cost.pricing_versions?.join(", ") || "—"}
                    </p>
                  </>
                )}
              </Section>
              {!workspace && (
                <Section title="System Health & Risk" resource={overview}>
                  {o?.health && (
                    <>
                      <Badge value={o.health.status} />
                      <p>
                        {
                          {
                            healthy: "AI systems operating normally.",
                            degraded:
                              "Some AI requests are failing. Monitoring.",
                            incident:
                              "AI service disruption detected. Immediate attention required.",
                          }[o.health.status]
                        }
                      </p>
                      <div className="au-results">
                        <span>
                          Error rate: <b>{percent(o.health.error_rate)}</b>
                        </span>
                        <span>
                          Timeout rate: <b>{percent(o.health.timeout_rate)}</b>
                        </span>
                        <span>
                          Failed requests:{" "}
                          <b>{fmt(o.health.failed + o.health.timeout)}</b>
                        </span>
                        <span>
                          Blocked: <b>{fmt(o.health.blocked)}</b>
                        </span>
                      </div>
                      <p className="au-muted">
                        Last {o.health.window_minutes} minutes · Blocked
                        requests are not failures.
                      </p>
                    </>
                  )}
                </Section>
              )}
            </div>
          )}
          <Section
            title="Usage Breakdown"
            resource={workspace ? overview : breakdown}
          >
            <div className="au-tabs" role="tablist">
              {(admin && !workspace ? TABS : TABS.slice(0, 2)).map(
                ([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={by === key}
                    className={by === key ? "active" : ""}
                    onClick={() => change({ by: key, breakdown_page: 1 })}
                  >
                    {label}
                  </button>
                ),
              )}
            </div>
            {!rows.length ? (
              <p className="au-muted">No AI activity in this period.</p>
            ) : (
              <div className="au-breakdown">
                {rows.map((r, i) => (
                  <div className="au-breakdown-row" key={r.key ?? i}>
                    <div>
                      <strong>
                        {admin && by === "workspace" && r.key ? (
                          <button
                            type="button"
                            className="au-link"
                            onClick={() => openWorkspace(r.key)}
                          >
                            {r.label}
                          </button>
                        ) : (
                          r.label
                        )}
                      </strong>
                      {r.archived && (
                        <small className="au-archived"> (deleted)</small>
                      )}
                      <span className="au-muted">
                        {fmt(r.tokens)} tokens
                        {admin && (
                          <>
                            {" "}
                            · <Money value={r.cost_usd} />
                          </>
                        )}
                      </span>
                      <div className="au-track">
                        <span
                          style={{
                            width: `${Math.max(0, Math.min(100, Number(r.share_pct) || 0))}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div className="au-breakdown-value">
                      <strong>
                        {fmt(
                          b.share_of === "calls"
                            ? r.provider_calls
                            : r.requests,
                        )}
                      </strong>
                      <small title={`${Number(r.share_pct).toFixed(1)}%`}>
                        {Math.round(r.share_pct)}%{" "}
                        {b.share_of === "calls" ? "of calls" : "of total"}{" "}
                        <span
                          className={`au-trend ${r.trend}`}
                          aria-label={r.trend}
                        >
                          {r.trend === "up"
                            ? "↑"
                            : r.trend === "down"
                              ? "↓"
                              : "—"}
                        </span>
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {admin && by === "workspace" && (
              <Pagination
                data={b}
                page={bp}
                size={20}
                onPage={(v) => change({ breakdown_page: v })}
              />
            )}
          </Section>
          {admin && !workspace && (
            <Section title="Anomaly Detection" resource={anomalies}>
              {anomalyRows.length ? (
                anomalyRows.map((a, i) => (
                  <div
                    className="au-anomaly"
                    key={`${a.workspace?.id}-${a.feature}-${i}`}
                  >
                    <div>
                      <button
                        type="button"
                        className="au-link"
                        onClick={() => openWorkspace(a.workspace.id)}
                      >
                        {a.ratio == null
                          ? `New high activity in ${a.feature_label} at ${a.workspace.name}`
                          : `Sudden spike in ${a.feature_label} at ${a.workspace.name}: ${Number(a.ratio).toFixed(1).replace(/\.0$/, "")}× the usual daily volume`}
                      </button>
                      {a.workspace.archived && (
                        <small className="au-archived"> (deleted)</small>
                      )}
                      <p className="au-muted">
                        Today (UTC) · {fmt(a.today_requests)} requests vs{" "}
                        {fmt(a.baseline_requests)}/day ·{" "}
                        <Money value={a.today_cost_usd} /> vs{" "}
                        <Money value={a.baseline_cost_usd} />
                        /day
                      </p>
                    </div>
                    <Badge value={a.severity} />
                  </div>
                ))
              ) : (
                <p className="au-muted">No unusual activity today.</p>
              )}
            </Section>
          )}
          <Panel className="au-section">
            <h2>{admin ? "AI Usage Logs" : "AI Activity Logs"}</h2>
            <div className="au-toolbar au-filters">
              {admin && (
                <label className="au-field au-search">
                  <span>Search</span>
                  <input
                    maxLength={100}
                    placeholder="Workspace, feature or result"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              )}
              <SelectFilter
                label="Feature"
                options={FEATURES}
                value={feature}
                onChange={(v) => filter("feature", v)}
              />
              <SelectFilter
                label="Channel"
                options={CHANNELS}
                value={channel}
                onChange={(v) => filter("channel", v)}
              />
              <SelectFilter
                label="Result"
                options={admin ? [...RESULTS, ["timeout", "Timeout"]] : RESULTS}
                value={result}
                onChange={(v) => filter("result", v)}
              />
              {admin && (
                <label className="au-check">
                  <input
                    type="checkbox"
                    checked={raw}
                    onChange={(e) =>
                      change({ view: e.target.checked ? "calls" : "", page: 1 })
                    }
                  />{" "}
                  Show raw calls
                </label>
              )}
              <label className="au-field">
                <span>Page size</span>
                <select
                  value={size}
                  onChange={(e) =>
                    change({ page_size: e.target.value, page: 1 })
                  }
                >
                  {[20, 50, 100].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              {conversation && (
                <button
                  type="button"
                  className="au-button"
                  onClick={() => filter("conversation_id", "")}
                >
                  Clear conversation filter ×
                </button>
              )}
            </div>
            {logs.loading ? (
              <div
                className="au-skeleton"
                role="status"
                aria-label="Loading logs"
              >
                <i />
                <i />
                <i />
              </div>
            ) : logs.error ? (
              <div role="alert" className="au-error">
                {errorText(logs.error)}{" "}
                <button
                  type="button"
                  className="au-button"
                  onClick={logs.reload}
                >
                  Retry
                </button>
              </div>
            ) : !logRows.length ? (
              <p className="au-muted">No AI requests in this period.</p>
            ) : raw ? (
              <CallTable
                rows={logRows}
                openDetail={setDetailId}
                openWorkspace={openWorkspace}
              />
            ) : (
              <div className="au-table-wrap">
                <table className="au-table">
                  <thead>
                    <tr>
                      {[
                        "Time",
                        ...(admin ? ["Workspace"] : []),
                        "Feature",
                        "Channel",
                        "Who",
                        "Result",
                        "Duration",
                        "Tokens",
                        ...(admin ? ["Cost"] : []),
                        "Details",
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {logRows.map((r) => (
                      <tr key={r.group_id}>
                        <td>{time(r.started_at)}</td>
                        {admin && (
                          <td>
                            <WorkspaceName
                              workspace={r.workspace}
                              onClick={openWorkspace}
                            />
                          </td>
                        )}
                        <td>{r.feature_label}</td>
                        <td>{r.channel_label}</td>
                        <td>{r.actor?.name}</td>
                        <td>
                          <Badge value={r.result} />
                        </td>
                        <td>{latency(r.latency_ms)}</td>
                        <td>{tokens(r.tokens)}</td>
                        {admin && (
                          <td>
                            <Money value={r.cost_usd} />
                          </td>
                        )}
                        <td>
                          <button
                            type="button"
                            className="au-link"
                            onClick={() => setDetailId(r.group_id)}
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              data={logs.data}
              page={page}
              size={size}
              onPage={(v) => change({ page: v })}
            />
          </Panel>
        </>
      )}
      {detailId && (
        <DetailDrawer
          key={detailId}
          api={api}
          admin={admin}
          id={detailId}
          close={closeDetail}
          onMissing={missingDetail}
          onForbidden={denyDetail}
          onConversation={(id) => {
            closeDetail();
            change({ conversation_id: id, view: "", page: 1 });
          }}
        />
      )}
    </div>
  );
}
