import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Link,
  useNavigate,
  useParams,
} from 'react-router-dom';

import {
  ClipboardList,
  Clock3,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';

import {
  PageHeader,
  StatGrid,
  StatCard,
  Panel,
  EmptyState,
  Modal,
  FormField,
  FieldSelect,
  FieldTextarea,
} from '../../../components/dashboard/common/DashboardUI';

import {
  DashboardPagination,
} from '../../../components/dashboard/common/DashboardControls';

import {
  useDashboardToast,
} from '../../../components/dashboard/common/DashboardToastProvider';

import {
  getDashboardFormErrors,
} from '../../../components/dashboard/common/dashboardFormErrors';

import {
  changeRequestsApi,
} from '../../../services/dashboard/change-requests.api';

import './ChangeRequestsPage.css';

/* ==========================================
   BACKEND ENUMS
   ========================================== */

const KINDS = {
  order_cancel: 'Order cancellation',

  appointment_cancel:
    'Appointment cancellation',

  appointment_reschedule:
    'Appointment reschedule',
};

const STATUSES = [
  'pending',
  'approved',
  'rejected',
  'withdrawn',
  'expired',
  'failed',
];

const PAGE_SIZE = 20;

const ROOT = '/dashboard/change-requests';

/* ==========================================
   DISPLAY HELPERS
   ========================================== */

const label = (value) =>
  value
    ? String(value).replaceAll('_', ' ')
    : '—';

const date = (value) => {
  if (!value) return '—';

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime())
    ? '—'
    : parsed.toLocaleString();
};

const linkFor = (row) =>
  row.order_id
    ? `/dashboard/orders?order_id=${encodeURIComponent(
        row.order_id
      )}`
    : row.appointment_id
      ? `/dashboard/appointments?appointment_id=${encodeURIComponent(
          row.appointment_id
        )}`
      : '';

/* ==========================================
   CHANGE REQUESTS PAGE
   ========================================== */

export default function ChangeRequestsPage() {
  const { changeRequestId } = useParams();

  const navigate = useNavigate();

  const toast = useDashboardToast();

  const [status, setStatus] =
    useState('pending');

  const [kind, setKind] = useState('');

  const [page, setPage] = useState(1);

  const [reload, setReload] = useState(0);

  const [list, setList] = useState(null);

  const [loading, setLoading] =
    useState(true);

  const [listError, setListError] =
    useState('');

  const [detail, setDetail] =
    useState(null);

  const [detailLoading, setDetailLoading] =
    useState(false);

  const [detailError, setDetailError] =
    useState('');

  const [decision, setDecision] =
    useState(null);

  const [note, setNote] = useState('');

  const [decisionError, setDecisionError] =
    useState('');

  const [noteError, setNoteError] =
    useState('');

  const [busy, setBusy] = useState(false);

  const [forbiddenId, setForbiddenId] =
    useState('');

  const lock = useRef(false);

  /* ==========================================
     SERVER-SIDE REQUEST LIST
     ========================================== */

  useEffect(() => {
    let active = true;

    setLoading(true);
    setListError('');

    changeRequestsApi
      .list({
        status,
        kind,
        page,
        page_size: PAGE_SIZE,
      })

      .then((data) => {
        if (!active) return;

        if (
          !Array.isArray(data?.items) ||
          !Number.isInteger(data.total) ||
          data.total < 0
        ) {
          throw new Error(
            'The server did not return a valid request list.'
          );
        }

        const lastPage = Math.max(
          1,
          Math.ceil(
            data.total / PAGE_SIZE
          )
        );

        if (page > lastPage) {
          setPage(lastPage);
          return;
        }

        setList(data);
      })

      .catch((error) => {
        if (!active) return;

        setList(null);

        setListError(
          error.message ||
            'Could not load requests.'
        );
      })

      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [status, kind, page, reload]);

  /* ==========================================
     REQUEST DETAILS
     ========================================== */

  useEffect(() => {
    let active = true;

    setDetail(null);
    setDetailError('');

    if (!changeRequestId) {
      setDetailLoading(false);

      return undefined;
    }

    setDetailLoading(true);

    changeRequestsApi
      .get(changeRequestId)

      .then((data) => {
        if (!active) return;

        const row =
          data?.request || data;

        if (
          String(row?.id) !==
          String(changeRequestId)
        ) {
          throw new Error(
            'Request details were not returned.'
          );
        }

        setDetail(row);
      })

      .catch((error) => {
        if (active) {
          setDetailError(
            error.message ||
              'Could not load request details.'
          );
        }
      })

      .finally(() => {
        if (active) {
          setDetailLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [changeRequestId, reload]);

  const refresh = () => {
    setReload((value) => value + 1);
  };

  /* ==========================================
     CONFIRMATION DIALOG
     ========================================== */

  const openDecision = (action) => {
    if (
      !detail ||
      detail.status !== 'pending' ||
      lock.current
    ) {
      return;
    }

    setDecision({
      action,
      row: detail,
    });

    setNote('');
    setDecisionError('');
    setNoteError('');
  };

  const closeDecision = () => {
    if (!lock.current) {
      setDecision(null);
    }
  };

  /* ==========================================
     APPROVE / REJECT
     ========================================== */

  const confirm = async () => {
    if (
      !decision ||
      lock.current
    ) {
      return;
    }

    const { action, row } = decision;

    lock.current = true;

    setBusy(true);
    setDecisionError('');
    setNoteError('');

    const toastId = toast.loading(
      'Updating request',
      'Waiting for backend confirmation.'
    );

    try {
      if (action === 'approve') {
        await changeRequestsApi.approve(
          row.id
        );
      } else {
        await changeRequestsApi.reject(
          row.id,
          note
        );
      }

      toast.update(
        toastId,
        'success',
        'Decision saved',
        'The backend confirmed the request update.'
      );

      setDecision(null);

      refresh();
    } catch (error) {
      const {
        fields,
        summary,
      } = getDashboardFormErrors(error);

      setNoteError(
        fields.note || ''
      );

      const slotConflict =
        error.code ===
        'APPOINTMENT_409_SLOT';

      const message = slotConflict
        ? 'The requested slot is no longer free. Open the appointment to choose another time, or reject the request.'
        : summary;

      setDecisionError(message);

      toast.update(
        toastId,
        'error',
        'Decision not confirmed',
        message
      );

      /* Permission denied */

      if (error.status === 403) {
        setForbiddenId(row.id);
        setDecision(null);
      }

      /* Request already decided or unavailable */

      if (
        error.status === 404 ||
        [
          'CHANGE_REQUEST_409_NOT_APPLICABLE',
          'CHANGE_REQUEST_409_DECIDED',
        ].includes(error.code)
      ) {
        setDecision(null);
        refresh();
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const current =
    detail?.id === changeRequestId
      ? detail
      : null;

  const canDecide =
    current?.status === 'pending' &&
    forbiddenId !== current?.id;

  /* ==========================================
     PAGE UI
     ========================================== */

  return (
    <div className="bb-change-requests">

      <PageHeader
        eyebrow="Manage"
        title="Change Requests"
        description="Review customer cancellation and rescheduling requests before applying changes."
        actions={
          <button
            type="button"
            className="dp-secondary-button"
            disabled={loading || busy}
            onClick={refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        }
      />

      {/* Backend counters */}

      <StatGrid columns={2}>
        <StatCard
          label="Waiting for a decision"
          value={list?.pending}
          icon={Clock3}
        />

        <StatCard
          label="Matching requests"
          value={list?.total}
          icon={ClipboardList}
          accent="lavender"
        />
      </StatGrid>

      {/* Request list */}

      <Panel className="bb-cr-panel">

        <div className="bb-cr-filters">

          <FormField label="Status">
            <FieldSelect
              value={status}
              onChange={(event) => {
                setStatus(
                  event.target.value
                );

                setPage(1);
              }}
            >
              <option value="">
                All statuses
              </option>

              {STATUSES.map((value) => (
                <option
                  key={value}
                  value={value}
                >
                  {label(value)}
                </option>
              ))}
            </FieldSelect>
          </FormField>

          <FormField label="Request type">
            <FieldSelect
              value={kind}
              onChange={(event) => {
                setKind(
                  event.target.value
                );

                setPage(1);
              }}
            >
              <option value="">
                All request types
              </option>

              {Object.entries(KINDS).map(
                ([value, name]) => (
                  <option
                    value={value}
                    key={value}
                  >
                    {name}
                  </option>
                )
              )}
            </FieldSelect>
          </FormField>

          <button
            className="dp-secondary-button"
            type="button"
            onClick={() => {
              setStatus('');
              setKind('');
              setPage(1);
            }}
          >
            Reset filters
          </button>
        </div>

        {loading ? (
          <p role="status">
            Loading requests…
          </p>
        ) : listError ? (
          <div
            className="dp-inline-notice dp-api-error"
            role="alert"
          >
            {listError}
          </div>
        ) : !list?.items.length ? (
          <EmptyState
            icon={ClipboardList}
            title="No matching requests"
            description="Requests will appear here when customers ask for changes."
          />
        ) : (
          <>
            <div className="bb-cr-list">

              {list.items.map((row) => (
                <Link
                  key={row.id}
                  className="bb-cr-row"
                  to={`${ROOT}/${encodeURIComponent(
                    row.id
                  )}`}
                  aria-current={
                    changeRequestId === row.id
                      ? 'page'
                      : undefined
                  }
                >
                  <div>
                    <strong>
                      {KINDS[row.kind] ||
                        label(row.kind)}
                    </strong>

                    <p>
                      {row.reference || '—'}
                      {' · '}
                      {row.customer_name || '—'}
                    </p>

                    <small>
                      {date(row.created_at)}
                      {' · '}
                      {label(row.channel)}
                    </small>
                  </div>

                  <span
                    className={`bb-cr-status ${
                      row.status === 'pending'
                        ? 'is-pending'
                        : ''
                    }`}
                  >
                    {label(row.status)}
                  </span>
                </Link>
              ))}

            </div>

            <DashboardPagination
              page={page}
              total={list.total}
              pageSize={PAGE_SIZE}
              disabled={loading}
              onChange={setPage}
            />
          </>
        )}
      </Panel>

      {/* Selected request details */}

      {changeRequestId && (
        <Panel className="bb-cr-panel">

          <div className="bb-cr-detail-heading">

            <h2>Request details</h2>

            <button
              className="dp-secondary-button"
              type="button"
              onClick={() =>
                navigate(ROOT)
              }
            >
              <ArrowLeft size={15} />

              Back to inbox
            </button>

          </div>

          {detailLoading ? (
            <p role="status">
              Loading details…
            </p>
          ) : detailError ? (
            <p
              className="dp-inline-notice dp-api-error"
              role="alert"
            >
              {detailError}
            </p>
          ) : (
            current && (
              <>

                {/* Changed target warning */}

                {current.target_changed ===
                  true && (
                  <p
                    className="bb-cr-warning"
                    role="alert"
                  >
                    The original order or appointment
                    has changed since this request was
                    made. Review its current details
                    before approving.
                  </p>
                )}

                <dl className="bb-cr-details">

                  {[
                    [
                      'Request',
                      KINDS[current.kind] ||
                        label(current.kind),
                    ],

                    [
                      'Status',
                      label(current.status),
                    ],

                    [
                      'Reference',
                      current.reference,
                    ],

                    [
                      'Customer',
                      current.customer_name,
                    ],

                    [
                      'Target status',
                      label(
                        current.target_status
                      ),
                    ],

                    [
                      'Requested on',
                      date(current.created_at),
                    ],

                    [
                      'Channel',
                      label(current.channel),
                    ],

                    ...(current.current_start_at
                      ? [
                          [
                            'Current appointment',
                            date(
                              current.current_start_at
                            ),
                          ],
                        ]
                      : []),

                    ...(current.requested_start_at
                      ? [
                          [
                            'Requested time',
                            date(
                              current.requested_start_at
                            ),
                          ],
                        ]
                      : []),

                    ...(current.requested_staff_id
                      ? [
                          [
                            'Requested staff ID',
                            current.requested_staff_id,
                          ],
                        ]
                      : []),

                    ...(current.decided_at
                      ? [
                          [
                            'Decision date',
                            date(
                              current.decided_at
                            ),
                          ],
                        ]
                      : []),

                    ...(current.decided_by_user_id
                      ? [
                          [
                            'Decided by user ID',
                            current.decided_by_user_id,
                          ],
                        ]
                      : []),

                    [
                      'Customer reason',
                      current.reason,
                    ],

                    ...(current.decision_note
                      ? [
                          [
                            'Decision note',
                            current.decision_note,
                          ],
                        ]
                      : []),

                    ...(current.status !==
                      'pending' &&
                    typeof current.customer_notified ===
                      'boolean'
                      ? [
                          [
                            'Notification',
                            current.customer_notified
                              ? 'Customer notified'
                              : 'Customer not notified',
                          ],
                        ]
                      : []),

                  ].map(([key, value]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>{value || '—'}</dd>
                    </div>
                  ))}

                </dl>

                {/* Linked record and chat */}

                <div className="bb-cr-actions">

                  {linkFor(current) && (
                    <Link
                      className="dp-secondary-button"
                      to={linkFor(current)}
                    >
                      Open{' '}
                      {current.order_id
                        ? 'order'
                        : 'appointment'}
                    </Link>
                  )}

                  {current.conversation_id && (
                    <Link
                      className="dp-secondary-button"
                      to={`/dashboard/chats?conversation_id=${encodeURIComponent(
                        current.conversation_id
                      )}`}
                    >
                      Open chat
                    </Link>
                  )}

                  {canDecide && (
                    <>
                      <button
                        className="dp-secondary-button"
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          openDecision('reject')
                        }
                      >
                        Reject
                      </button>

                      <button
                        className="dp-primary-button"
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          openDecision('approve')
                        }
                      >
                        Approve
                      </button>
                    </>
                  )}

                </div>

                {forbiddenId === current.id && (
                  <p
                    role="alert"
                    className="bb-cr-warning"
                  >
                    You do not have permission
                    to decide this request.
                  </p>
                )}

              </>
            )
          )}
        </Panel>
      )}

      {/* Approve / reject confirmation */}

      {decision && (
        <Modal
          title={
            decision.action === 'approve'
              ? 'Approve change request?'
              : 'Reject change request?'
          }

          description={
            decision.row.reference || ''
          }

          error={decisionError}

          onClose={closeDecision}

          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={busy}
                onClick={closeDecision}
              >
                Cancel
              </button>

              <button
                type="button"
                className="dp-primary-button"
                disabled={busy}
                onClick={confirm}
              >
                {busy
                  ? 'Working…'
                  : 'Confirm'}
              </button>
            </>
          }
        >
          <p>
            {decision.action === 'approve'
              ? 'This applies the requested change using backend rules.'
              : 'This rejects the request without applying the requested change.'}
          </p>

          {decision.row.target_changed &&
            decision.action === 'approve' && (
              <p className="bb-cr-warning">
                The target has changed.
                Confirm only after checking
                the latest details.
              </p>
            )}

          {decision.action === 'reject' && (
            <FormField
              label="Note to customer (optional)"
              error={noteError}
            >
              <FieldTextarea
                value={note}
                disabled={busy}
                onChange={(event) => {
                  setNote(
                    event.target.value
                  );

                  setNoteError('');
                }}
              />
            </FormField>
          )}
        </Modal>
      )}

    </div>
  );
}