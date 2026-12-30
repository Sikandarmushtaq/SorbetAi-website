import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, ImageOff, RefreshCw } from 'lucide-react';
import { advertisingApi as api } from '../../../services/dashboard/advertising.api';
import { useOptionalDashboardToast } from '../../../components/dashboard/common/DashboardToastProvider';
import { useWorkspace } from '../../../context/WorkspaceContext';
import {
  buildPeriodQuery,
  describeInsightsError,
  describeLimitation,
  formatBudget,
  formatComparisonDelta,
  formatDateTime,
  formatMetricValue,
  INVENTORY_STATES,
  isCursorResetError,
  isZeroDeliveryReport,
  METRIC_LABELS,
  metricStateNote,
  PERIOD_PRESETS,
  PRIMARY_KPI_KEYS,
  readable,
  resolvePeriodParams,
  SORT_FIELDS,
  TREND_METRIC_KEYS,
} from './advertisingInsights.helpers';

// Shared SVG trend chart — draws gaps for missing/non-available days (never zeros).
function TrendChart({ points = [], metricKey, onMetricChange, currency }) {
  const numericPoints = useMemo(
    () =>
      points.map((pt, idx) => {
        const m = pt?.metrics?.[metricKey];
        const valid =
          pt?.state === 'available' &&
          m &&
          ['available', 'confirmed_zero', 'stale'].includes(m.state) &&
          m.value !== null &&
          m.value !== undefined &&
          Number.isFinite(Number(m.value));
        return {
          idx,
          date: pt?.date || '',
          valid,
          num: valid ? Number(m.value) : null,
          display: formatMetricValue(m, currency),
          state: pt?.state,
        };
      }),
    [points, metricKey, currency],
  );

  const validValues = numericPoints.filter((p) => p.valid).map((p) => p.num);
  const maxVal = validValues.length ? Math.max(...validValues, 1) : 1;
  const minVal = validValues.length ? Math.min(...validValues, 0) : 0;
  const span = maxVal - minVal || 1;

  // Build disconnected polyline segments whenever a gap occurs
  const segments = useMemo(() => {
    const out = [];
    let current = [];
    const total = Math.max(numericPoints.length - 1, 1);
    numericPoints.forEach((pt, i) => {
      if (!pt.valid) {
        if (current.length) {
          out.push(current);
          current = [];
        }
        return;
      }
      const x = 16 + (i / total) * 608;
      const y = 148 - ((pt.num - minVal) / span) * 124;
      current.push({ x, y, ...pt });
    });
    if (current.length) out.push(current);
    return out;
  }, [numericPoints, minVal, span]);

  return (
    <div className="bb-ads-panel">
      <div className="bb-ads-header">
        <div>
          <h2>Daily trend</h2>
          {metricKey === 'reach' && (
            <small>Daily reach values overlap and must not be added up.</small>
          )}
        </div>
        <select
          aria-label="Trend metric"
          value={metricKey}
          onChange={(e) => onMetricChange(e.target.value)}
        >
          {TREND_METRIC_KEYS.map((key) => (
            <option key={key} value={key}>
              {METRIC_LABELS[key] || key}
            </option>
          ))}
        </select>
      </div>

      {!points.length ? (
        <p>No daily trend points available for this period.</p>
      ) : !validValues.length ? (
        <p>No synchronized daily values for {METRIC_LABELS[metricKey] || metricKey} in this period.</p>
      ) : (
        <div className="bb-ads-chart-wrap">
          <svg viewBox="0 0 640 172" className="bb-ads-chart" role="img" aria-label={`Daily ${METRIC_LABELS[metricKey] || metricKey} chart`}>
            <line x1="16" y1="148" x2="624" y2="148" stroke="#dedfd3" strokeWidth="1" />
            <line x1="16" y1="86" x2="624" y2="86" stroke="#ecece2" strokeDasharray="3 3" strokeWidth="1" />
            <line x1="16" y1="24" x2="624" y2="24" stroke="#ecece2" strokeDasharray="3 3" strokeWidth="1" />
            {segments.map((seg, sIdx) => (
              <g key={sIdx}>
                {seg.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#10372a"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                  />
                )}
                {seg.map((p) => (
                  <circle key={p.idx} cx={p.x} cy={p.y} r="3.2" fill="#ff7a59">
                    <title>{`${p.date}: ${p.display}`}</title>
                  </circle>
                ))}
              </g>
            ))}
          </svg>
          <div className="bb-ads-chart-axis">
            <small>{points[0]?.date}</small>
            <small>{points[Math.floor(points.length / 2)]?.date}</small>
            <small>{points[points.length - 1]?.date}</small>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiGrid({ metrics, comparison, currency }) {
  const keys = PRIMARY_KPI_KEYS.filter((k) => metrics && Object.prototype.hasOwnProperty.call(metrics, k));
  if (!keys.length) return null;
  return (
    <div className="bb-ads-stats">
      {keys.map((key) => {
        const metric = metrics[key];
        const note = metricStateNote(metric);
        const delta = formatComparisonDelta(comparison?.metrics?.[key]);
        return (
          <div key={key} className="bb-ads-kpi">
            <small>{METRIC_LABELS[key] || key}</small>
            <strong className="bb-ads-kpi-val">{formatMetricValue(metric, currency)}</strong>
            {note && <small className="bb-ads-kpi-note">{note}</small>}
            {delta && <small className="bb-ads-kpi-delta">{delta}</small>}
          </div>
        );
      })}
    </div>
  );
}

function ConversionsPanel({ conversions, currency, limitations = [] }) {
  if (!Array.isArray(conversions) || !conversions.length) return null;
  return (
    <div className="bb-ads-panel">
      <div>
        <h2>Conversions by action type</h2>
        <small>Action types overlap and are never added together.</small>
        {limitations.includes('conversions_truncated') && (
          <small>{describeLimitation('conversions_truncated')}</small>
        )}
      </div>
      <div className="bb-ads-table-wrap">
        <table className="bb-ads-table">
          <thead>
            <tr>
              <th>Action type</th>
              <th>Specific Conversions</th>
              <th>Value</th>
              <th>Cost per Action</th>
              <th>ROAS</th>
            </tr>
          </thead>
          <tbody>
            {conversions.map((row, idx) => (
              <tr key={row.action_type || idx}>
                <td>{readable(row.action_type)}</td>
                <td>{formatMetricValue(row.count, currency)}</td>
                <td>{formatMetricValue(row.value, currency)}</td>
                <td>{formatMetricValue(row.cost, currency)}</td>
                <td>{formatMetricValue(row.roas, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportingBanners({ reporting, comparison, syncStatus, isSyncing, metrics }) {
  const notices = [];
  if (isSyncing) {
    if (syncStatus?.initial_sync?.state === 'in_progress') {
      notices.push(`Initial synchronization in progress${syncStatus.initial_sync.stage ? ` (${readable(syncStatus.initial_sync.stage)})` : ''}.`);
    } else {
      notices.push(
        `Syncing Meta Ads reports${(syncStatus?.pending_reports || 0) > 0 ? ` (${syncStatus.pending_reports} pending)` : '…'}`,
      );
    }
  }
  if (syncStatus?.provider?.state && syncStatus.provider.state !== 'ok') {
    notices.push(
      `Meta provider status: ${readable(syncStatus.provider.state)}${syncStatus.provider.retry_at ? ` · retry at ${formatDateTime(syncStatus.provider.retry_at)}` : ''}.`,
    );
  }
  if (reporting?.state && reporting.state !== 'complete') {
    notices.push(
      reporting.state === 'partial'
        ? `Partial reporting (${reporting.covered_days}/${reporting.requested_days} days covered). Totals appear once complete.`
        : 'Report data is not synchronized for this period yet.',
    );
  }
  if (reporting?.snapshot_state === 'pending') {
    notices.push('Exact-range reach and frequency snapshot is syncing in the background.');
  } else if (reporting?.snapshot_state === 'failed') {
    notices.push('Latest exact-range snapshot failed. You can retry using Refresh reports.');
  } else if (reporting?.snapshot_state === 'not_synchronized') {
    notices.push('Exact-range reach and frequency snapshot has not been synchronized yet.');
  }
  if (isZeroDeliveryReport(reporting, metrics)) {
    notices.push('No ad delivery was recorded for this period.');
  }
  if (reporting?.is_stale) {
    notices.push(`Data is older than 12 hours (last synced ${formatDateTime(reporting.last_synced_at)}).`);
  }
  if (comparison?.state === 'unavailable' && comparison?.reason === 'outside_supported_history') {
    notices.push('Previous period comparison is outside supported history.');
  } else if (comparison?.state === 'not_synchronized') {
    notices.push('Previous period comparison is being synchronized.');
  }
  (reporting?.limitations || []).forEach((lim) => notices.push(describeLimitation(lim)));

  if (!notices.length) return null;
  return (
    <div className="bb-ads-banner">
      {notices.map((text, i) => (
        <p key={i} style={{ margin: '2px 0' }}>{text}</p>
      ))}
    </div>
  );
}

function CreativePreview({ creative }) {
  const [broken, setBroken] = useState(false);
  if (!creative) return <p>No creative metadata available.</p>;
  const preview = creative.preview || {};
  const imgSrc = preview.image_url || preview.thumbnail_url || '';

  return (
    <div className="bb-ads-panel">
      <div className="bb-ads-header">
        <h2>Ad creative</h2>
        <small>Format: {readable(creative.format)}</small>
      </div>
      <div className="bb-ads-creative-grid">
        <div className="bb-ads-creative-media">
          {preview.state === 'available' && imgSrc && !broken ? (
            <img
              src={imgSrc}
              alt={creative.headline || creative.name || 'Ad preview'}
              onError={() => setBroken(true)}
            />
          ) : (
            <div className="bb-ads-creative-placeholder">
              <ImageOff size={24} />
              <small>
                {broken
                  ? 'Preview image expired at Meta'
                  : preview.state === 'unsupported'
                    ? 'Preview unsupported for this format'
                    : 'No preview image available'}
              </small>
            </div>
          )}
        </div>
        <div className="bb-ads-creative-copy">
          {creative.headline && <strong>{creative.headline}</strong>}
          {creative.primary_text && <p style={{ whiteSpace: 'pre-wrap' }}>{creative.primary_text}</p>}
          {creative.description && <p style={{ whiteSpace: 'pre-wrap' }}>{creative.description}</p>}
          {creative.call_to_action_type && <small>CTA: {readable(creative.call_to_action_type)}</small>}
          {creative.destination_url && (
            <a
              href={creative.destination_url}
              target="_blank"
              rel="noopener noreferrer"
              className="bb-ads-ext-link"
            >
              Open destination <ExternalLink size={14} />
            </a>
          )}
          {creative.instagram_permalink_url && (
            <a
              href={creative.instagram_permalink_url}
              target="_blank"
              rel="noopener noreferrer"
              className="bb-ads-ext-link"
            >
              Instagram post <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>

      {Array.isArray(preview.cards) && preview.cards.length > 0 && (
        <div className="bb-ads-carousel-cards">
          {preview.cards.map((card, i) => (
            <div key={i} className="bb-ads-carousel-card">
              <strong>{card.headline || `Card ${i + 1}`}</strong>
              {card.description && <small>{card.description}</small>}
              {card.destination_url && (
                <a href={card.destination_url} target="_blank" rel="noopener noreferrer" className="bb-ads-ext-link">
                  Link <ExternalLink size={12} />
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Main Insights Workspace — renders screens K (Overview), L (Ad Campaigns), M (Campaign), N (Ad Set), O (Ad).
export default function AdvertisingInsights({
  account,
  view,
  entityId,
  onNavigate,
  onReauthorize,
}) {
  const toast = useOptionalDashboardToast();
  const workspace = useWorkspace();
  const subscribeSocket = workspace?.subscribeSocket;
  const socketStatus = workspace?.socketStatus || 'disconnected';
  const accountId = account?.id;
  const currency = account?.currency || '';
  const timeZone = account?.timezone_name || '';

  const [period, setPeriod] = useState({
    preset: 'last_30d',
    since: '',
    until: '',
    compare: 'previous_period',
  });
  const [trendMetric, setTrendMetric] = useState('spend');

  // Syncing indicator and 5-minute Refresh button cooldown are kept strictly separate
  const [syncStatus, setSyncStatus] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const refreshLock = useRef(false);

  // Screen data states
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [overview, setOverview] = useState(null);
  const [trends, setTrends] = useState(null);
  const [detail, setDetail] = useState(null);

  // List state (campaigns, ad-sets, ads)
  const [listItems, setListItems] = useState([]);
  const [listMeta, setListMeta] = useState({ sort: null, next_cursor: null, inventory_complete: true, reporting: null });
  const [listLoading, setListLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [inventoryFilter, setInventoryFilter] = useState('');
  const [sortBy, setSortBy] = useState('spend');
  const [direction, setDirection] = useState('desc');
  const [reportReloadTick, setReportReloadTick] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const customIncomplete = period.preset === 'custom' && (!period.since || !period.until);
  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

  // Real-time WebSocket handler for advertising.insights.sync_updated (PR #74)
  useEffect(() => {
    if (!subscribeSocket || !accountId) return undefined;
    return subscribeSocket((type, event) => {
      if (type !== 'ads-sync' || !event || event.account_id !== accountId) return;

      if (event.cooldown_cleared === true) {
        setCooldownUntil(0);
      }

      if (event.status === 'failed') {
        toast?.error(
          'Ad insights sync failed',
          event.cooldown_cleared ? 'You can retry now.' : 'Please try refreshing again.',
        );
      }

      setSyncStatus((prev) => ({
        ...(prev || {}),
        pending_reports: Number.isInteger(event.pending_reports)
          ? event.pending_reports
          : prev?.pending_reports || 0,
        refresh_active: Boolean(event.refresh_active),
      }));

      if (!event.refresh_active && (event.pending_reports === 0 || event.pending_reports == null)) {
        setIsSyncing(false);
        setReportReloadTick((n) => n + 1);
      }
    });
  }, [subscribeSocket, accountId, toast]);

  // Initial sync-status check (and reconnect truth check). Fallback polling runs ONLY when WebSocket is disconnected.
  useEffect(() => {
    if (!accountId) return undefined;
    const abort = new AbortController();
    let timer;
    let wasActive = false;

    const checkSync = async () => {
      try {
        const data = await api.syncStatus(accountId, abort.signal);
        if (abort.signal.aborted) return;
        setSyncStatus(data);
        if (data?.refresh?.retry_after_seconds > 0) {
          setCooldownUntil(Date.now() + data.refresh.retry_after_seconds * 1000);
        } else if (data?.refresh?.permitted === true) {
          setCooldownUntil(0);
        }
        const active =
          data?.initial_sync?.state === 'in_progress' ||
          (data?.pending_reports || 0) > 0 ||
          data?.refresh_active === true;
        setIsSyncing(active);
        if (wasActive && !active) {
          setReportReloadTick((n) => n + 1);
        }
        wasActive = active;
        if (active && data?.sync_available !== false && socketStatus !== 'connected') {
          timer = setTimeout(checkSync, 5000);
        }
      } catch {
        // Keep silent on background sync status check failures
      }
    };

    checkSync();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [accountId, socketStatus]);

  // Load main view (K: overview, M: campaign, N: ad-set, O: ad)
  useEffect(() => {
    if (!accountId || customIncomplete || view === 'campaigns') return undefined;
    const abort = new AbortController();
    setLoading(true);
    setError(null);

    const run = async () => {
      try {
        const periodParams = buildPeriodQuery(period, true, timeZone);
        const trendParams = buildPeriodQuery(period, false, timeZone);

        if (view === 'overview') {
          const [ov, tr] = await Promise.all([
            api.overview(accountId, periodParams, abort.signal),
            api.trends(accountId, trendParams, abort.signal),
          ]);
          if (abort.signal.aborted) return;
          setOverview(ov);
          setTrends(tr);
          setDetail(null);
        } else if (view === 'campaign' && entityId) {
          const [det, tr] = await Promise.all([
            api.campaignDetail(accountId, entityId, periodParams, abort.signal),
            api.trends(accountId, { ...trendParams, campaign_id: entityId }, abort.signal),
          ]);
          if (abort.signal.aborted) return;
          setDetail(det);
          setTrends(tr);
        } else if (view === 'ad-set' && entityId) {
          const [det, tr] = await Promise.all([
            api.adSetDetail(accountId, entityId, periodParams, abort.signal),
            api.trends(accountId, { ...trendParams, ad_set_id: entityId }, abort.signal),
          ]);
          if (abort.signal.aborted) return;
          setDetail(det);
          setTrends(tr);
        } else if (view === 'ad' && entityId) {
          const [det, tr] = await Promise.all([
            api.adDetail(accountId, entityId, periodParams, abort.signal),
            api.trends(accountId, { ...trendParams, ad_id: entityId }, abort.signal),
          ]);
          if (abort.signal.aborted) return;
          setDetail(det);
          setTrends(tr);
        }
      } catch (err) {
        if (!abort.signal.aborted) setError(err);
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    };

    run();
    return () => abort.abort();
  }, [accountId, view, entityId, period, timeZone, customIncomplete, reportReloadTick]);

  // Load entity lists (L: campaigns, M children: ad-sets, N children: ads)
  const fetchList = useCallback(
    async (cursor = null, append = false, signal = undefined) => {
      if (!accountId || customIncomplete) return;
      if (!['campaigns', 'campaign', 'ad-set'].includes(view)) return;
      setListLoading(true);
      if (!append) setError(null);

      const query = {
        ...buildPeriodQuery(period, false, timeZone),
        search: debouncedSearch || undefined,
        effective_status: statusFilter || undefined,
        inventory_state: inventoryFilter || undefined,
        sort: sortBy,
        direction,
        limit: 25,
        cursor: cursor || undefined,
      };

      try {
        let res;
        if (view === 'campaigns') {
          res = await api.campaigns(accountId, query, signal);
        } else if (view === 'campaign' && entityId) {
          res = await api.adSets(accountId, { ...query, campaign_id: entityId }, signal);
        } else if (view === 'ad-set' && entityId) {
          res = await api.ads(accountId, { ...query, ad_set_id: entityId }, signal);
        }
        if (signal?.aborted || !res) return;
        setListItems((prev) => (append ? [...prev, ...(res.items || [])] : res.items || []));
        setListMeta({
          sort: res.sort || null,
          next_cursor: res.next_cursor || null,
          inventory_complete: res.inventory_complete !== false,
          reporting: res.reporting || null,
        });
      } catch (err) {
        if (signal?.aborted) return;
        // Doc rule #7: on cursor_scope_changed / cursor_invalid, drop all loaded pages and restart without cursor
        if (isCursorResetError(err) && cursor) {
          setListItems([]);
          setListMeta((m) => ({ ...m, next_cursor: null }));
          toast?.warning('List updated', 'Reloading from the first page with fresh data.');
          fetchList(null, false, signal);
          return;
        }
        setError(err);
      } finally {
        if (!signal?.aborted) {
          setListLoading(false);
          if (view === 'campaigns') setLoading(false);
        }
      }
    },
    [accountId, customIncomplete, view, entityId, period, timeZone, debouncedSearch, statusFilter, inventoryFilter, sortBy, direction, toast],
  );

  useEffect(() => {
    if (!['campaigns', 'campaign', 'ad-set'].includes(view)) return undefined;
    const abort = new AbortController();
    fetchList(null, false, abort.signal);
    return () => abort.abort();
  }, [view, fetchList, reportReloadTick]);

  const handleRefresh = async () => {
    if (refreshLock.current || !accountId || cooldownSeconds > 0) return;
    refreshLock.current = true;
    setRefreshBusy(true);
    const level =
      view === 'ad'
        ? 'ad'
        : view === 'ad-set'
          ? 'adset'
          : view === 'campaign' || view === 'campaigns'
            ? 'campaign'
            : 'account';
    try {
      const resolvedPeriod = resolvePeriodParams(period, timeZone);
      const res = await api.refresh(accountId, {
        ...resolvedPeriod,
        level,
      });
      setIsSyncing(true);
      if (res?.retry_after_seconds > 0) {
        setCooldownUntil(Date.now() + res.retry_after_seconds * 1000);
      }
      if (res?.status === 'already_pending') {
        toast?.info('Refresh already queued', 'Waiting for Meta reports to finish syncing.');
      } else if (res?.queue_full) {
        toast?.warning('Refresh partially queued', 'Some reports were queued; remaining reports will load later.');
      } else {
        toast?.success('Refresh queued', 'New reports are being fetched in the background.');
      }
    } catch (err) {
      if (err?.data?.retry_after_seconds || err?.retryAfter) {
        setCooldownUntil(Date.now() + Number(err.data?.retry_after_seconds || err.retryAfter) * 1000);
      }
      const message = describeInsightsError(err);
      if (err?.status === 429) toast?.warning('Refresh unavailable', message);
      else toast?.error('Refresh failed', message);
    } finally {
      refreshLock.current = false;
      setRefreshBusy(false);
    }
  };

  const activeReporting = overview?.reporting || detail?.reporting || listMeta.reporting;
  const activeComparison = overview?.comparison || detail?.comparison;
  const activeMetrics = overview?.metrics || detail?.metrics;
  const refreshPermitted =
    syncStatus?.sync_available !== false &&
    (activeReporting?.refresh?.permitted !== false || cooldownSeconds === 0) &&
    cooldownSeconds === 0;

  if (!accountId) {
    return (
      <div className="bb-ads-panel">
        <p>Select a connected Meta ad account to view insights.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Shared Period + Refresh Toolbar */}
      <div className="bb-ads-panel">
        <div className="bb-ads-header">
          <div className="bb-ads-filters">
            <select
              aria-label="Date range preset"
              value={period.preset}
              onChange={(e) =>
                setPeriod((p) => ({
                  ...p,
                  preset: e.target.value,
                  since: e.target.value === 'custom' ? p.since : '',
                  until: e.target.value === 'custom' ? p.until : '',
                }))
              }
            >
              {PERIOD_PRESETS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            {period.preset === 'custom' && (
              <>
                <input
                  type="date"
                  aria-label="Start date"
                  value={period.since}
                  onChange={(e) => setPeriod((p) => ({ ...p, since: e.target.value }))}
                />
                <input
                  type="date"
                  aria-label="End date"
                  value={period.until}
                  onChange={(e) => setPeriod((p) => ({ ...p, until: e.target.value }))}
                />
              </>
            )}

            {view !== 'campaigns' && (
              <select
                aria-label="Comparison period"
                value={period.compare}
                onChange={(e) => setPeriod((p) => ({ ...p, compare: e.target.value }))}
              >
                <option value="previous_period">Compare: Previous period</option>
                <option value="none">Compare: None</option>
              </select>
            )}
          </div>

          <div className="bb-ads-actions">
            <button
              type="button"
              className="dp-secondary-button"
              disabled={refreshBusy || !refreshPermitted}
              onClick={handleRefresh}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <RefreshCw size={15} />
              {refreshBusy
                ? 'Queueing…'
                : cooldownSeconds > 0
                  ? `Refresh in ${cooldownSeconds}s`
                  : 'Refresh reports'}
            </button>
          </div>
        </div>
        {activeReporting?.last_synced_at && (
          <small>
            Last synced: {formatDateTime(activeReporting.last_synced_at)} · Time zone: {account.timezone_name || '—'} · Currency: {currency || '—'}
          </small>
        )}
      </div>

      {/* Error State (including 409 reauth / access_lost) */}
      {error && (
        <div className="bb-ads-error" role="alert">
          <p style={{ margin: 0 }}>{describeInsightsError(error)}</p>
          {error?.code === 'ADVERTISING_409_STATE' &&
            error?.data?.reason === 'connection_reauthorization_required' &&
            account?.connection?.id &&
            onReauthorize && (
              <button
                type="button"
                className="dp-secondary-button"
                style={{ marginTop: 10 }}
                onClick={() => onReauthorize(account.connection.id)}
              >
                Reauthorize connection
              </button>
            )}
        </div>
      )}

      <ReportingBanners
        reporting={activeReporting}
        comparison={activeComparison}
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        metrics={activeMetrics}
      />

      {loading && !error && <p role="status">Loading Meta Ads insights…</p>}

      {/* SCREEN K: OVERVIEW */}
      {!loading && !error && view === 'overview' && overview && (
        <>
          <KpiGrid metrics={overview.metrics} comparison={overview.comparison} currency={currency} />
          <TrendChart
            points={trends?.points || []}
            metricKey={trendMetric}
            onMetricChange={setTrendMetric}
            currency={currency}
          />

          <div className="bb-ads-panel">
            <h2>Ad campaign counts</h2>
            {overview.campaigns?.is_complete ? (
              <div className="bb-ads-stats">
                <div><small>Total ad campaigns</small><strong>{overview.campaigns.total ?? 0}</strong></div>
                <div><small>Active</small><strong>{overview.campaigns.active ?? 0}</strong></div>
                {(overview.campaigns.by_effective_status || []).map((row) => (
                  <div key={row.effective_status}>
                    <small>{readable(row.effective_status)}</small>
                    <strong>{row.count}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <p>Ad campaign inventory is still synchronizing.</p>
            )}
          </div>

          <div className="bb-ads-panel">
            <div className="bb-ads-header">
              <h2>Top ad campaigns by spend</h2>
              <button
                type="button"
                className="dp-secondary-button"
                onClick={() => onNavigate('campaigns')}
              >
                View all ad campaigns
              </button>
            </div>
            {overview.top_campaigns?.available === false ? (
              <p>Top ad campaigns will appear once campaign reporting for this period is complete.</p>
            ) : !(overview.top_campaigns?.items || []).length ? (
              <p>No ad campaigns with spend in this period.</p>
            ) : (
              <div className="bb-ads-table-wrap">
                <table className="bb-ads-table">
                  <thead>
                    <tr>
                      <th>Ad campaign</th>
                      <th>Status</th>
                      <th>Total Spend</th>
                      <th>Impressions</th>
                      <th>All Clicks</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {overview.top_campaigns.items.map((item) => (
                      <tr key={item.id}>
                        <td><strong>{item.name || item.external_id || 'Unnamed ad campaign'}</strong></td>
                        <td>{readable(item.effective_status)}</td>
                        <td>{formatMetricValue(item.metrics?.spend, currency)}</td>
                        <td>{formatMetricValue(item.metrics?.impressions, currency)}</td>
                        <td>{formatMetricValue(item.metrics?.clicks, currency)}</td>
                        <td>
                          <button
                            type="button"
                            className="dp-secondary-button"
                            onClick={() => onNavigate('campaign', item.id)}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <ConversionsPanel
            conversions={overview.conversions}
            currency={currency}
            limitations={overview.reporting?.limitations}
          />
        </>
      )}

      {/* SCREEN M: CAMPAIGN DETAIL */}
      {!loading && !error && view === 'campaign' && detail && (
        <>
          <div className="bb-ads-panel">
            <div className="bb-ads-header">
              <div>
                <button
                  type="button"
                  className="dp-secondary-button"
                  onClick={() => onNavigate('campaigns')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 8 }}
                >
                  <ArrowLeft size={14} /> Back to ad campaigns
                </button>
                <h2>{detail.campaign?.name || detail.campaign?.external_id || 'Ad campaign'}</h2>
                <small>
                  Status: {readable(detail.campaign?.effective_status)} · Inventory: {readable(detail.campaign?.inventory_state)} · Objective: {readable(detail.campaign?.objective)}
                </small>
              </div>
            </div>
            <div className="bb-ads-stats">
              <div><small>Daily budget</small><strong>{formatBudget(detail.campaign?.daily_budget)}</strong></div>
              <div><small>Lifetime budget</small><strong>{formatBudget(detail.campaign?.lifetime_budget)}</strong></div>
              <div><small>Buying type</small><strong>{readable(detail.campaign?.buying_type)}</strong></div>
              <div><small>Bid strategy</small><strong>{readable(detail.campaign?.bid_strategy)}</strong></div>
            </div>
          </div>

          <KpiGrid metrics={detail.metrics} comparison={detail.comparison} currency={currency} />
          <TrendChart
            points={trends?.points || []}
            metricKey={trendMetric}
            onMetricChange={setTrendMetric}
            currency={currency}
          />
          <ConversionsPanel
            conversions={detail.conversions}
            currency={currency}
            limitations={detail.reporting?.limitations}
          />
        </>
      )}

      {/* SCREEN N: AD SET DETAIL */}
      {!loading && !error && view === 'ad-set' && detail && (
        <>
          <div className="bb-ads-panel">
            <div>
              <button
                type="button"
                className="dp-secondary-button"
                onClick={() =>
                  detail.ad_set?.campaign?.id
                    ? onNavigate('campaign', detail.ad_set.campaign.id)
                    : onNavigate('campaigns')
                }
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 8 }}
              >
                <ArrowLeft size={14} /> Back to ad campaign
              </button>
              <h2>{detail.ad_set?.name || detail.ad_set?.external_id || 'Ad set'}</h2>
              <small>
                Status: {readable(detail.ad_set?.effective_status)} · Optimization: {readable(detail.ad_set?.optimization_goal)} · Billing: {readable(detail.ad_set?.billing_event)}
              </small>
            </div>

            <div className="bb-ads-stats">
              <div><small>Daily budget</small><strong>{formatBudget(detail.ad_set?.daily_budget)}</strong></div>
              <div><small>Lifetime budget</small><strong>{formatBudget(detail.ad_set?.lifetime_budget)}</strong></div>
              <div><small>Bid amount</small><strong>{formatBudget(detail.ad_set?.bid_amount)}</strong></div>
              <div>
                <small>Schedule</small>
                <strong>
                  {detail.ad_set?.start_time ? formatDateTime(detail.ad_set.start_time) : '—'}
                </strong>
                {detail.ad_set?.end_time && <small>Ends: {formatDateTime(detail.ad_set.end_time)}</small>}
              </div>
            </div>

            {detail.ad_set?.targeting && (
              <div className="bb-ads-banner">
                <strong>Audience summary</strong>
                <small>Summary only — interests, regions, and exclusions are not stored.</small>
                <p style={{ margin: '6px 0 0' }}>
                  Countries: {(detail.ad_set.targeting.countries || []).join(', ') || '—'} · Ages: {detail.ad_set.targeting.age_min ?? '—'}–{detail.ad_set.targeting.age_max ?? '—'} · Custom audiences: {detail.ad_set.targeting.custom_audience_count ?? 0}
                </p>
              </div>
            )}
          </div>

          <KpiGrid metrics={detail.metrics} comparison={detail.comparison} currency={currency} />
          <TrendChart
            points={trends?.points || []}
            metricKey={trendMetric}
            onMetricChange={setTrendMetric}
            currency={currency}
          />
          <ConversionsPanel
            conversions={detail.conversions}
            currency={currency}
            limitations={detail.reporting?.limitations}
          />
        </>
      )}

      {/* SCREEN O: AD DETAIL */}
      {!loading && !error && view === 'ad' && detail && (
        <>
          <div className="bb-ads-panel">
            <div>
              <button
                type="button"
                className="dp-secondary-button"
                onClick={() =>
                  detail.ad?.ad_set?.id
                    ? onNavigate('ad-set', detail.ad.ad_set.id)
                    : onNavigate('campaigns')
                }
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 8 }}
              >
                <ArrowLeft size={14} /> Back to ad set
              </button>
              <h2>{detail.ad?.name || detail.ad?.external_id || 'Ad'}</h2>
              <small>
                Status: {readable(detail.ad?.effective_status)} · Inventory: {readable(detail.ad?.inventory_state)}
              </small>
            </div>

            {Array.isArray(detail.ad?.issues) && detail.ad.issues.length > 0 && (
              <div className="bb-ads-error">
                <strong>Delivery issues</strong>
                {detail.ad.issues.map((issue, idx) => (
                  <p key={idx} style={{ margin: '4px 0' }}>
                    [{readable(issue.level)}] {issue.summary || readable(issue.error_type)}
                  </p>
                ))}
              </div>
            )}
          </div>

          <CreativePreview creative={detail.ad?.creative} />
          <KpiGrid metrics={detail.metrics} comparison={detail.comparison} currency={currency} />
          <TrendChart
            points={trends?.points || []}
            metricKey={trendMetric}
            onMetricChange={setTrendMetric}
            currency={currency}
          />
          <ConversionsPanel
            conversions={detail.conversions}
            currency={currency}
            limitations={detail.reporting?.limitations}
          />
        </>
      )}

      {/* LIST PANEL: Screen L (Ad Campaigns), Screen M children (Ad Sets), Screen N children (Ads) */}
      {['campaigns', 'campaign', 'ad-set'].includes(view) && !error && (
        <div className="bb-ads-panel">
          <div className="bb-ads-header">
            <h2>
              {view === 'campaigns' ? 'Ad campaigns' : view === 'campaign' ? 'Ad sets' : 'Ads'}
            </h2>
            <div className="bb-ads-filters">
              <input
                aria-label="Search"
                maxLength={100}
                placeholder="Search name or Meta ID"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                aria-label="Effective status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused</option>
                <option value="ARCHIVED">Archived</option>
                <option value="DELETED">Deleted</option>
              </select>
              <select
                aria-label="Inventory state"
                value={inventoryFilter}
                onChange={(e) => setInventoryFilter(e.target.value)}
              >
                <option value="">All inventory states</option>
                {INVENTORY_STATES.map((st) => (
                  <option key={st} value={st}>
                    {readable(st)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort by"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                {SORT_FIELDS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Sort: {opt.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort direction"
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
              >
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </select>
            </div>
          </div>

          {/* Doc rule #8: visibly state when sort.is_fallback is true */}
          {listMeta.sort?.is_fallback && (
            <div className="bb-ads-banner">
              Sorted by name (A–Z) because reporting for this period is incomplete ({readable(listMeta.sort.reason)}).
            </div>
          )}

          {!listMeta.inventory_complete && (
            <small>Inventory synchronization is still in progress.</small>
          )}

          {listLoading && !listItems.length ? (
            <p role="status">Loading…</p>
          ) : !listItems.length ? (
            <p>No matching items for this period.</p>
          ) : (
            <div className="bb-ads-table-wrap">
              <table className="bb-ads-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Status</th>
                    <th>Inventory</th>
                    {view !== 'ad-set' && <th>Daily budget</th>}
                    <th>Total Spend</th>
                    <th>Impressions</th>
                    <th>All Clicks</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {listItems.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.name || row.external_id || '—'}</strong>
                        {row.external_id && <small>{row.external_id}</small>}
                      </td>
                      <td>{readable(row.effective_status)}</td>
                      <td>{readable(row.inventory_state)}</td>
                      {view !== 'ad-set' && <td>{formatBudget(row.daily_budget)}</td>}
                      <td>{formatMetricValue(row.metrics?.spend, currency)}</td>
                      <td>{formatMetricValue(row.metrics?.impressions, currency)}</td>
                      <td>{formatMetricValue(row.metrics?.clicks, currency)}</td>
                      <td>
                        <button
                          type="button"
                          className="dp-secondary-button"
                          onClick={() =>
                            onNavigate(
                              view === 'campaigns' ? 'campaign' : view === 'campaign' ? 'ad-set' : 'ad',
                              row.id,
                            )
                          }
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {listMeta.next_cursor && (
            <div className="bb-ads-actions">
              <button
                type="button"
                className="dp-secondary-button"
                disabled={listLoading}
                onClick={() => fetchList(listMeta.next_cursor, true)}
              >
                {listLoading ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
