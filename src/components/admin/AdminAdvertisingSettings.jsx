import { useState } from 'react';
import { AlertCircle, BarChart3, CheckCircle2, Megaphone } from 'lucide-react';
import { formatDate } from './AdminUI';

const settingLabel = (key) =>
  key === 'advertising.enabled'
    ? 'Advertising access'
    : key === 'advertising.accounts.max'
      ? 'Account limit'
      : key === 'advertising.insights.enabled'
        ? 'Ad insights'
        : key;
const display = (value) =>
  typeof value === 'boolean' ? (value ? 'Enabled' : 'Disabled') : String(value ?? '—');

export default function AdminAdvertisingSettings({ value, onSave, disabled = false }) {
  const [enabled, setEnabled] = useState(value.enabled === true);
  const [insightsEnabled, setInsightsEnabled] = useState(value.insights_enabled === true);
  const [limit, setLimit] = useState(String(value.accounts_max ?? ''));
  const [reason, setReason] = useState('');
  const [review, setReview] = useState(false);

  const changed =
    enabled !== (value.enabled === true) ||
    insightsEnabled !== (value.insights_enabled === true) ||
    Number(limit) !== value.accounts_max;
  const valid =
    changed &&
    /^\d+$/.test(limit) &&
    Number(limit) <= 50 &&
    reason.trim().length >= 1 &&
    reason.trim().length <= 200 &&
    typeof value.revision === 'string';
  const change = (setter) => (e) => {
    setter(e.target.value);
    setReview(false);
  };

  return (
    <div className="bb-wm-ads">
      <section className="bb-wm-card">
        <div className="bb-wm-card-head">
          <div>
            <h3>Ad Manager access</h3>
            <p>Enable access, configure connected Meta ad account limits, and manage read-only insights entitlement.</p>
          </div>
          <span className={'bb-wm-badge ' + (value.enabled ? 'is-on' : 'is-off')}>
            {value.enabled ? 'Enabled' : 'Disabled'}
          </span>
        </div>

        <div className="bb-wm-metrics">
          <div><small>Connected accounts</small><strong>{value.accounts_connected ?? '—'}</strong></div>
          <div><small>Current account limit</small><strong>{value.accounts_max ?? '—'}</strong></div>
          <div><small>Server availability</small><span className={'bb-wm-badge ' + (value.available_on_server ? 'is-on' : 'is-off')}>{value.available_on_server ? 'Available' : 'Off'}</span></div>
          <div><small>Account onboarding</small><span className={'bb-wm-badge ' + (value.onboarding_available_on_server ? 'is-on' : 'is-off')}>{value.onboarding_available_on_server ? 'Available' : 'Off'}</span></div>
          <div><small>Insights dashboard</small><span className={'bb-wm-badge ' + (value.insights_available_on_server ? 'is-on' : 'is-off')}>{value.insights_available_on_server ? 'Available' : 'Off'}</span></div>
          <div><small>Insights sync</small><span className={'bb-wm-badge ' + (value.sync_available_on_server ? 'is-on' : 'is-off')}>{value.sync_available_on_server ? 'Available' : 'Off'}</span></div>
        </div>

        {!value.available_on_server || !value.onboarding_available_on_server ? (
          <div className="bb-wm-alert">
            <AlertCircle size={19} />
            <div>
              <strong>Server setup is not ready</strong>
              <p>You can save workspace access and limits, but customers cannot start a new connection until the required backend switches and configuration are enabled.</p>
            </div>
          </div>
        ) : (
          <div className="bb-wm-note">
            <CheckCircle2 size={16} /> Server and onboarding are available.
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valid || disabled) return;
            if (!review) {
              setReview(true);
              return;
            }
            const saved = await onSave({
              enabled,
              accounts_max: Number(limit),
              insights_enabled: insightsEnabled,
              reason: reason.trim(),
              expected_revision: value.revision,
            });
            if (saved) {
              setReason('');
              setReview(false);
            }
          }}
        >
          <label className="bb-wm-switch-row">
            <span className="bb-wm-switch-text">
              <Megaphone size={20} />
              <span>
                <strong>Enable Ad Manager</strong>
                <small>Allow authorized users to access the module when the server is ready.</small>
              </span>
            </span>
            <input
              className="bb-wm-switch"
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                setEnabled(e.target.checked);
                setReview(false);
              }}
              disabled={disabled || review}
            />
          </label>

          <label className="bb-wm-switch-row">
            <span className="bb-wm-switch-text">
              <BarChart3 size={20} />
              <span>
                <strong>Enable Ad Insights</strong>
                <small>Grant read-only Meta Ads reports. Server dashboard and sync switches remain controlled by backend configuration.</small>
              </span>
            </span>
            <input
              className="bb-wm-switch"
              type="checkbox"
              checked={insightsEnabled}
              onChange={(e) => {
                setInsightsEnabled(e.target.checked);
                setReview(false);
              }}
              disabled={disabled || review}
            />
          </label>

          <div className="bb-wm-form">
            <label>
              Maximum connected accounts
              <input type="number" min="0" max="50" step="1" value={limit} onChange={change(setLimit)} disabled={disabled || review} />
              <small>0–50 accounts. Zero provides no new connection slots.</small>
            </label>
            <label>
              Reason <span className="bb-wm-required">Required</span>
              <textarea rows={2} value={reason} maxLength={200} onChange={change(setReason)} disabled={disabled || review} placeholder="Example: Approve Meta Ads insights pilot." />
              <small>{reason.length}/200</small>
            </label>
          </div>

          {review && (
            <div className="bb-wm-review">
              <strong>Review advertising change</strong>
              <p>
                Access: {value.enabled ? 'Enabled' : 'Disabled'} → {enabled ? 'Enabled' : 'Disabled'} · Limit: {value.accounts_max} → {limit} · Insights: {value.insights_enabled ? 'Enabled' : 'Disabled'} → {insightsEnabled ? 'Enabled' : 'Disabled'}
              </p>
              <p>Existing connections, saved reports, and ads running at Meta are not removed.</p>
            </div>
          )}

          <div className="bb-wm-actions">
            {review && (
              <button type="button" className="bb-wm-secondary" disabled={disabled} onClick={() => setReview(false)}>
                Back
              </button>
            )}
            <button type="submit" className="bb-wm-primary" disabled={disabled || !valid}>
              {disabled ? 'Saving…' : review ? 'Confirm & save' : 'Review advertising settings'}
            </button>
          </div>
        </form>
      </section>

      <section className="bb-wm-card">
        <h3>Advertising history</h3>
        {(value.history || []).length ? (
          (value.history || []).map((row, i) => (
            <article key={i} className="bb-wm-history">
              <strong>{settingLabel(row.key)}: {display(row.previous)} → {display(row.value)}</strong>
              <p>{row.reason}</p>
              <small>{row.actor_name || row.actor_type} · {formatDate(row.created_at)}</small>
            </article>
          ))
        ) : (
          <p className="bb-wm-empty">No advertising changes recorded.</p>
        )}
      </section>
    </div>
  );
}
