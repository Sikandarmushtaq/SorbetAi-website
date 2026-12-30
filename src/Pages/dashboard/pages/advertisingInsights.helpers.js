// Formatting, validation, and state helpers for Meta Ads Insights (Phase 04).
// Follows ADVERTISING_API.md strictly: null is never zero, decimals stay strings,
// budgets never expose raw_amount as money, reach & conversions are never summed.

export const PERIOD_PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last_7d', label: 'Last 7 days' },
  { value: 'last_14d', label: 'Last 14 days' },
  { value: 'last_30d', label: 'Last 30 days' },
  { value: 'last_60d', label: 'Last 60 days' },
  { value: 'last_90d', label: 'Last 90 days' },
  { value: 'custom', label: 'Custom range' },
];

export const SORT_FIELDS = [
  { value: 'spend', label: 'Total Spend' },
  { value: 'impressions', label: 'Impressions' },
  { value: 'clicks', label: 'All Clicks' },
  { value: 'inline_link_clicks', label: 'Link Clicks' },
  { value: 'ctr', label: 'CTR (All)' },
  { value: 'inline_link_click_ctr', label: 'CTR (Link)' },
  { value: 'cpc', label: 'CPC (All)' },
  { value: 'cost_per_inline_link_click', label: 'CPC (Link)' },
  { value: 'cpm', label: 'CPM' },
  { value: 'name', label: 'Name' },
  { value: 'created_time', label: 'Created time' },
];

export const INVENTORY_STATES = [
  'present',
  'archived',
  'confirmed_deleted',
  'missing_from_inventory',
  'unknown',
  'missing_metadata',
];

export const METRIC_LABELS = {
  spend: 'Total Spend',
  impressions: 'Impressions',
  reach: 'Reach',
  frequency: 'Frequency',
  clicks: 'All Clicks',
  inline_link_clicks: 'Link Clicks',
  ctr: 'CTR (All)',
  inline_link_click_ctr: 'CTR (Link)',
  cpc: 'CPC (All)',
  cost_per_inline_link_click: 'CPC (Link)',
  cpm: 'CPM',
  leads: 'Leads',
  cost_per_lead: 'Cost per Lead',
  purchase_value: 'Attributed Purchase Value',
  purchase_roas: 'ROAS',
};

export const PRIMARY_KPI_KEYS = [
  'spend',
  'impressions',
  'reach',
  'frequency',
  'clicks',
  'inline_link_clicks',
  'ctr',
  'inline_link_click_ctr',
  'cpc',
  'cost_per_inline_link_click',
  'cpm',
  'leads',
  'cost_per_lead',
  'purchase_value',
  'purchase_roas',
];

export const TREND_METRIC_KEYS = [
  'spend',
  'impressions',
  'clicks',
  'inline_link_clicks',
  'reach',
  'ctr',
  'cpc',
  'cpm',
  'leads',
];

export function readable(value) {
  return String(value || '—').replace(/_/g, ' ');
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function incrementDigitString(digits) {
  const arr = digits.split('');
  let carry = 1;
  for (let i = arr.length - 1; i >= 0 && carry; i -= 1) {
    const next = Number(arr[i]) + carry;
    if (next === 10) {
      arr[i] = '0';
    } else {
      arr[i] = String(next);
      carry = 0;
    }
  }
  return carry ? '1' + arr.join('') : arr.join('');
}

// Round a decimal string for display only (no arithmetic on floats).
export function roundDecimalString(raw, decimals = 2) {
  if (raw === null || raw === undefined || raw === '') return '—';
  const str = String(raw).trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(str)) return str;
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [intPart, fracPart = ''] = unsigned.split('.');
  if (decimals <= 0) {
    const roundUp = fracPart.length > 0 && Number(fracPart[0]) >= 5;
    const rounded = roundUp ? incrementDigitString(intPart) : intPart;
    const formatted = rounded.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (negative && rounded !== '0' ? '-' : '') + formatted;
  }
  const padded = fracPart.padEnd(decimals + 1, '0');
  let digits = intPart + padded.slice(0, decimals);
  if (Number(padded[decimals]) >= 5) {
    digits = incrementDigitString(digits).padStart(decimals + 1, '0');
  } else {
    digits = digits.padStart(decimals + 1, '0');
  }
  const outInt = digits.slice(0, -decimals) || '0';
  const outFrac = digits.slice(-decimals);
  const formattedInt = outInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = negative && (outInt !== '0' || /[1-9]/.test(outFrac)) ? '-' : '';
  return `${sign}${formattedInt}.${outFrac}`;
}

export function formatMetricValue(metric, currency = '') {
  if (!metric || typeof metric !== 'object') return '—';
  if (['unavailable', 'incomplete', 'not_synchronized'].includes(metric.state)) {
    return '—';
  }
  if (metric.value === null || metric.value === undefined) {
    return metric.state === 'confirmed_zero' ? '0' : '—';
  }
  const unit = metric.unit;
  if (unit === 'currency') {
    const decimals = currency === 'JPY' || currency === 'KRW' ? 0 : currency === 'KWD' || currency === 'BHD' || currency === 'OMR' ? 3 : 2;
    const amount = roundDecimalString(metric.value, decimals);
    return currency ? `${currency} ${amount}` : amount;
  }
  if (unit === 'percent') {
    return `${roundDecimalString(metric.value, 2)}%`;
  }
  if (unit === 'multiplier') {
    return `${roundDecimalString(metric.value, 2)}x`;
  }
  if (unit === 'ratio') {
    return roundDecimalString(metric.value, 2);
  }
  // Integer or fractional count
  const str = String(metric.value).trim();
  if (/^-?\d+$/.test(str)) {
    return str.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  return roundDecimalString(str, 2);
}

export function metricStateNote(metric) {
  if (!metric) return '';
  if (metric.state === 'stale') return 'Stale data';
  if (metric.state === 'confirmed_zero') return 'Confirmed zero';
  if (metric.state === 'incomplete') return 'Incomplete period';
  if (metric.state === 'not_synchronized') return 'Not synced yet';
  if (metric.state === 'unavailable') {
    if (metric.reason === 'no_provider_rows') return 'No delivery';
    if (metric.reason === 'non_additive_requires_snapshot') return 'Snapshot pending';
    if (metric.reason === 'zero_denominator') return 'Zero denominator';
    return metric.reason ? readable(metric.reason) : 'Unavailable';
  }
  return '';
}

// Never display raw_amount as money and never divide by 100.
export function formatBudget(budget) {
  if (!budget) return '—';
  if (budget.conversion_available === true && budget.display_amount != null) {
    return budget.currency
      ? `${budget.currency} ${budget.display_amount}`
      : String(budget.display_amount);
  }
  return 'Budget set, amount not available yet';
}

export function formatComparisonDelta(entry) {
  if (!entry) return null;
  if (entry.comparable && entry.percent_change !== null && entry.percent_change !== undefined) {
    const str = String(entry.percent_change).trim();
    const prefix = str.startsWith('-') || str === '0' ? '' : '+';
    return `${prefix}${roundDecimalString(str, 1)}% vs previous period`;
  }
  if (entry.reason === 'previous_zero') return 'Previous period was 0';
  if (entry.reason === 'partial_day_comparison') return 'Comparison hidden (includes today)';
  if (entry.reason === 'incomplete_period') return 'Comparison pending';
  if (entry.reason === 'unavailable_operand') return 'Not comparable';
  return null;
}

// Resolve YYYY-MM-DD in the ad account's IANA timezone (never browser local or UTC).
function accountTodayParts(timeZone) {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = fmt.formatToParts(new Date());
    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    const d = Number(parts.find((p) => p.type === 'day')?.value);
    if (y && m && d) return { y, m, d };
  } catch {
    // Fallback below if timezone is invalid
  }
  const now = new Date();
  return { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1, d: now.getUTCDate() };
}

function shiftCalendarDate({ y, m, d }, offsetDays) {
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

// Map frontend-only presets (last_60d, last_90d) to inclusive preset=custom in account timezone.
export function resolvePeriodParams(period, timeZone) {
  const preset = period.preset || 'last_30d';
  if (preset === 'last_60d' || preset === 'last_90d') {
    const days = preset === 'last_60d' ? 60 : 90;
    const today = accountTodayParts(timeZone);
    return {
      preset: 'custom',
      since: shiftCalendarDate(today, -days),
      until: shiftCalendarDate(today, -1),
    };
  }
  if (preset === 'custom') {
    return {
      preset: 'custom',
      since: period.since || undefined,
      until: period.until || undefined,
    };
  }
  return { preset };
}

export function buildPeriodQuery(period, includeCompare = false, timeZone = '') {
  const query = resolvePeriodParams(period, timeZone);
  if (includeCompare) {
    query.compare = period.compare || 'previous_period';
  }
  return query;
}

export function isZeroDeliveryReport(reporting, metrics) {
  if (reporting?.state !== 'complete' || reporting?.snapshot_state !== 'fresh') {
    return false;
  }
  if (!metrics || typeof metrics !== 'object') return false;
  const entries = Object.values(metrics).filter(Boolean);
  return (
    entries.length > 0 &&
    entries.every(
      (m) =>
        m.state === 'unavailable' &&
        (m.reason === 'no_provider_rows' || m.reason === 'zero_denominator' || m.reason === 'missing_operand'),
    )
  );
}

export function isCursorResetError(err) {
  return (
    err?.status === 422 &&
    ['cursor_scope_changed', 'cursor_invalid'].includes(err?.data?.reason)
  );
}

export function describeInsightsError(err) {
  const code = err?.code;
  const reason = err?.data?.reason || err?.data?.disabled_reason;
  if (code === 'ADVERTISING_403_DISABLED') {
    if (reason === 'insights_not_released') return 'Meta Ads Insights dashboard is not released on this server yet.';
    if (reason === 'insights_disabled_for_workspace') return 'Meta Ads Insights is disabled for this workspace.';
    return 'Ad Manager is currently disabled.';
  }
  if (code === 'ADVERTISING_409_STATE') {
    if (reason === 'account_disconnected') return 'This ad account has been disconnected.';
    if (reason === 'account_access_lost') return 'Access to this ad account was lost at Meta.';
    if (reason === 'connection_reauthorization_required') return 'This Meta connection needs reauthorization before reports can load.';
    if (reason === 'connection_disconnected') return 'This Meta connection has been disconnected.';
    if (reason === 'account_metadata_incomplete') return 'Ad account metadata is incomplete. Waiting for synchronization.';
    if (reason === 'account_currency_changed') return 'This ad account currency changed at Meta and requires review.';
  }
  if (code === 'ADVERTISING_503_UNAVAILABLE') {
    return 'Synchronization is currently turned off on the server.';
  }
  if (code === 'RATE_LIMIT_429') {
    if (reason === 'cooldown') return `Refresh is on cooldown. Try again in ${err?.data?.retry_after_seconds || err?.retryAfter || 60}s.`;
    if (reason === 'queue_full') return 'The report queue for this ad account is currently full. Try again shortly.';
  }
  return err?.message || 'Unable to load Meta Ads insights.';
}

export function describeLimitation(code) {
  if (code === 'partial_day') return 'Includes today (partial day — figures may still change).';
  if (code === 'report_too_large') return 'Some Meta reports exceeded page limits and will be retried later.';
  if (code === 'conversions_truncated') return 'Showing the first 100 conversion action types.';
  if (code === 'account_metadata_incomplete') return 'Account metadata is still being synchronized.';
  return readable(code);
}
