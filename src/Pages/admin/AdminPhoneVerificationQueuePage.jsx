import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { AdminPageHeader, AdminStatus } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/AdminToastProvider';
import { Modal } from '../../components/dashboard/common/DashboardUI';
import AdminPhoneVerification from '../../components/admin/AdminPhoneVerification';
import { phoneVerificationApi } from '../../services/phoneVerification.api';
import { errorText } from '../../services/profileIdentity.api';
import './AdminBusinessPages.css';
import './AdminDeletionRequestsPage.css';

const STATUSES = ['open', 'done', 'cancelled', 'all'];
const PAGE_SIZE = 25;
const label = (value) => String(value || '—').replaceAll('_', ' ');
const formatDate = (value) =>
  value && !Number.isNaN(new Date(value).getTime())
    ? new Date(value).toLocaleString()
    : '—';

// Superadmin manual phone verification assist queue (reuses existing admin CSS & components)
export default function AdminPhoneVerificationQueuePage() {
  const toast = useAdminToast();
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [busy, setBusy] = useState(false);

  const listController = useRef(null);
  const detailController = useRef(null);
  const lock = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const reload = useCallback(async () => {
    listController.current?.abort();
    const controller = new AbortController();
    listController.current = controller;
    setLoading(true);
    setError('');
    try {
      const data = await phoneVerificationApi.adminAssistList(
        { status, search: debounced, page, page_size: PAGE_SIZE },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!Array.isArray(data?.items) || !Number.isInteger(data?.total)) {
        throw new Error('Invalid phone verification queue response.');
      }
      setRows(data.items);
      setTotal(data.total);
    } catch (err) {
      if (!controller.signal.aborted) {
        setRows([]);
        setTotal(0);
        setError(errorText(err));
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [status, debounced, page]);

  useEffect(() => {
    reload();
    return () => listController.current?.abort();
  }, [reload]);

  useEffect(() => () => detailController.current?.abort(), []);

  const loadDetail = useCallback(async (requestId) => {
    detailController.current?.abort();
    const controller = new AbortController();
    detailController.current = controller;
    setDetail({ request_id: requestId });
    setDetailLoading(true);
    setDetailError('');
    setCancelling(false);
    setAdminNote('');
    try {
      const value = await phoneVerificationApi.adminAssistDetail(
        requestId,
        controller.signal,
      );
      if (!controller.signal.aborted) setDetail(value);
    } catch (err) {
      if (!controller.signal.aborted) setDetailError(errorText(err));
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  }, []);

  const closeDetail = () => {
    if (lock.current) return;
    if (cancelling) {
      setCancelling(false);
      setDetailError('');
      return;
    }
    detailController.current?.abort();
    setDetail(null);
  };

  const confirmCancel = async () => {
    if (lock.current || !detail?.request_id || detail.status !== 'open') return;
    lock.current = true;
    setBusy(true);
    setDetailError('');
    try {
      await toast.track(
        () =>
          phoneVerificationApi.adminAssistCancel(
            detail.request_id,
            adminNote.trim() || undefined,
          ),
        {
          loading: 'Cancelling request…',
          success: 'Assist request cancelled',
          error: 'Could not cancel request',
        },
      );
      setCancelling(false);
      setAdminNote('');
      await Promise.all([loadDetail(detail.request_id), reload()]);
    } catch (err) {
      setDetailError(errorText(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="bb-own-page bb-deletion-page">
      <AdminPageHeader
        title="Phone Verification Requests"
        eyebrow="PLATFORM / USERS"
        description="Review owner manual phone verification requests when WhatsApp verification fails technically."
      >
        <button
          type="button"
          className="bb-admin-btn bb-admin-btn-light"
          onClick={() => reload()}
          disabled={loading}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </AdminPageHeader>

      <section className="dp-panel bb-admin-panel bb-own-card">
        <div className="bb-own-card-content">
          <h2>Assist queue ({total})</h2>
          <div className="bb-own-grid">
            <label className="bb-own-field">
              Search
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Email, phone, or request UUID"
              />
            </label>
            <label className="bb-own-field">
              Status
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                {STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {label(value)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {loading && <p role="status">Loading requests…</p>}
          {error && (
            <p className="bb-own-error" role="alert">
              {error}
            </p>
          )}

          {!loading && !error && (
            <div className="bb-own-table">
              <table>
                <thead>
                  <tr>
                    <th>Owner</th>
                    <th>Phone</th>
                    <th>Failure reason</th>
                    <th>User reason</th>
                    <th>Requested</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.request_id}>
                      <td>
                        <strong>{row.user_full_name || '—'}</strong>
                        <div>{row.user_email || '—'}</div>
                      </td>
                      <td>{row.phone || '—'}</td>
                      <td>{label(row.failure_reason)}</td>
                      <td className="bb-deletion-reason">{row.user_reason || '—'}</td>
                      <td>{formatDate(row.created_at)}</td>
                      <td>
                        <AdminStatus value={label(row.status)} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="bb-admin-btn bb-admin-btn-light"
                          onClick={() => loadDetail(row.request_id)}
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={7}>No matching phone verification requests.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          <div className="bb-own-actions">
            <button
              type="button"
              className="bb-admin-btn bb-admin-btn-light"
              disabled={loading || page <= 1}
              onClick={() => setPage((v) => v - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              type="button"
              className="bb-admin-btn bb-admin-btn-light"
              disabled={loading || page >= pages}
              onClick={() => setPage((v) => v + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {detail && (
        <Modal
          title={cancelling ? 'Cancel assist request?' : 'Phone verification request'}
          onClose={closeDetail}
          error={detailError}
          footer={
            <>
              <button
                type="button"
                className="bb-admin-btn bb-admin-btn-light"
                onClick={closeDetail}
                disabled={busy}
              >
                {cancelling ? 'Back' : 'Close'}
              </button>
              {cancelling ? (
                <button
                  type="button"
                  className="bb-admin-btn bb-admin-btn-primary"
                  disabled={busy}
                  onClick={confirmCancel}
                >
                  {busy ? 'Cancelling…' : 'Confirm cancel'}
                </button>
              ) : (
                !detailLoading &&
                detail.status === 'open' && (
                  <button
                    type="button"
                    className="bb-admin-btn bb-admin-btn-light"
                    onClick={() => setCancelling(true)}
                  >
                    Cancel request
                  </button>
                )
              )}
            </>
          }
        >
          <div className="bb-deletion-detail">
            {detailLoading ? (
              <p>Loading detail…</p>
            ) : detail.status ? (
              <>
                <div className="bb-deletion-person-card">
                  <small>Requested by</small>
                  <strong>{detail.user_full_name || '—'}</strong>
                  <span>{detail.user_email || '—'}</span>
                  {detail.user_id && (
                    <Link to={`/admin/users/${detail.user_id}`}>
                      Open user profile
                    </Link>
                  )}
                </div>

                <dl>
                  {[
                    ['Status', label(detail.status)],
                    ['Phone', detail.phone || '—'],
                    ['Failure reason', label(detail.failure_reason)],
                    ['Challenge ID', detail.challenge_id || '—'],
                    [
                      'Phone verified',
                      detail.phone_verified === true
                        ? `Yes (${formatDate(detail.phone_verified_at)})`
                        : 'No',
                    ],
                    ['Requested', formatDate(detail.created_at)],
                  ].map(([title, value]) => (
                    <div key={title}>
                      <dt>{title}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>

                {detail.user_reason && (
                  <>
                    <strong>User reason</strong>
                    <p className="bb-deletion-reason">{detail.user_reason}</p>
                  </>
                )}

                {detail.note && (
                  <>
                    <strong>Additional user note</strong>
                    <p className="bb-deletion-reason">{detail.note}</p>
                  </>
                )}

                {detail.admin_note && (
                  <>
                    <strong>Admin note</strong>
                    <p className="bb-deletion-reason">{detail.admin_note}</p>
                  </>
                )}

                {cancelling ? (
                  <label className="bb-own-field">
                    Admin note (optional)
                    <textarea
                      rows={3}
                      value={adminNote}
                      disabled={busy}
                      placeholder="Example: Asked user to resend from correct SIM."
                      onChange={(e) => setAdminNote(e.target.value)}
                    />
                  </label>
                ) : (
                  detail.user_id && (
                    <AdminPhoneVerification
                      key={detail.request_id}
                      user={{
                        phone: detail.phone,
                        phone_verified: detail.phone_verified,
                      }}
                      userId={detail.user_id}
                      onRefresh={() => {
                        loadDetail(detail.request_id);
                        reload();
                      }}
                    />
                  )
                )}
              </>
            ) : (
              <p>Request details are unavailable.</p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
