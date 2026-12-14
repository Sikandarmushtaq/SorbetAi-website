import { useCallback, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AdminPageHeader, AdminFeedback } from '../../components/admin/AdminUI';
import { ReferralSignupTable, parseReferralSignups, useReferralData } from '../../components/dashboard/common/ReferralSignupTable';
import { adminReferralsApi } from '../../services/admin/adminReferrals.api';
import '../../components/dashboard/common/DashboardControls.css';

const pageSize = 20;
const initialFilters = { referral_code: '', referrer_workspace_id: '', state: '' };
const states = ['pending_verification', 'registered', 'qualified', 'rewarded', 'rejected', 'revoked'];
const label = key => key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const knownCounts = new Set(['total', 'total_referrals', 'total_signups', 'businesses_invited', 'signups_pending', 'subscribed_count', 'registered', 'pending', 'pending_verification', 'qualified', 'rewarded', 'rejected', 'revoked']);
// Summary schema is not specified in the guide. Render only actual nonnegative count fields.
function summaryCards(data) {
  const counts = data?.stats ?? data?.summary ?? data?.counts ?? data;
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return [];
  return Object.entries(counts).filter(([key, value]) => (knownCounts.has(key) || /(?:_count|_signups|_referrals)$/.test(key)) && typeof value === 'number' && Number.isInteger(value) && value >= 0).map(([key, value]) => ({ key, value }));
}
export default function AdminReferralsPage() {
  const [draft, setDraft] = useState(initialFilters);
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const loadSummary = useCallback(signal => adminReferralsApi.summary(signal), []);
  const loadList = useCallback(async signal => parseReferralSignups(await adminReferralsApi.signups({ ...filters, page, page_size: pageSize }, signal)), [filters, page]);
  const summary = useReferralData(loadSummary, revision);
  const list = useReferralData(loadList, revision);
  const cards = summaryCards(summary.data);
  const refresh = () => setRevision(n => n + 1);
  const applyFilters = event => { event.preventDefault(); setPage(1); setFilters({ referral_code: draft.referral_code.trim(), referrer_workspace_id: draft.referrer_workspace_id.trim(), state: draft.state }); };
  const reset = () => { setDraft(initialFilters); setFilters(initialFilters); setPage(1); };
  const rows = list.data?.rows ?? [];
  const total = list.data?.total;
  const hasNext = total != null ? page * pageSize < total : rows.length === pageSize;
  return <div>
    <AdminPageHeader title="Referrals" eyebrow="INSIGHTS / REFERRALS" description="Track referral registrations across workspaces for future discounts.">
      <button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={refresh} disabled={summary.loading || list.loading}><RefreshCw size={15} /> Refresh</button>
    </AdminPageHeader>
    <section className="dp-panel bb-admin-panel">
      <div className="rft-heading"><div><h2>Referral overview</h2><p>Platform-wide referral activity. Rewards are coming soon.</p></div></div>
      {summary.loading || summary.error ? <AdminFeedback loading={summary.loading} error={summary.error} onRetry={refresh} /> : cards.length ? <div className="rft-summary">{cards.map(card => <article key={card.key}><span>{label(card.key)}</span><strong>{card.value.toLocaleString()}</strong></article>)}</div> : <p className="rft-feedback">No recognized referral counters were returned. Verify the summary response schema.</p>}
    </section>
    <section className="dp-panel bb-admin-panel" style={{ marginTop: 16 }}>
      <div className="rft-heading"><div><h2>Referral signup records</h2><p>Read-only ledger of referrers and referred businesses.</p></div></div>
      <form className="rft-controls" onSubmit={applyFilters}>
        <label>Referral code<input value={draft.referral_code} onChange={e => setDraft(d => ({ ...d, referral_code: e.target.value }))} placeholder="Exact referral code" /></label>
        <label>Referrer workspace ID<input value={draft.referrer_workspace_id} onChange={e => setDraft(d => ({ ...d, referrer_workspace_id: e.target.value }))} placeholder="Workspace UUID" /></label>
        <label>Status<select value={draft.state} onChange={e => setDraft(d => ({ ...d, state: e.target.value }))}><option value="">All statuses</option>{states.map(state => <option key={state} value={state}>{label(state)}</option>)}</select></label>
        <button className="bb-admin-btn bb-admin-btn-primary" type="submit">Apply filters</button><button className="bb-admin-btn bb-admin-btn-light" type="button" onClick={reset}>Clear</button>
      </form>
      {list.loading || list.error || !rows.length ? <AdminFeedback loading={list.loading} error={list.error} empty={!rows.length} onRetry={refresh} emptyTitle="No referral signup records" emptyDescription="No records match the selected filters." /> : <ReferralSignupTable rows={rows} admin />}
      <div className="rft-pager"><span>Page {page}{total != null ? ` · ${total} records` : ''}</span><button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={list.loading || page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button><button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={list.loading || Boolean(list.error) || !hasNext} onClick={() => setPage(p => p + 1)}>Next</button></div>
    </section>
  </div>;
}