import {
  useEffect,
  useState,
} from 'react';

import {
  Clock3,
  UserRound,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';

import {
  workspaceMembersApi,
} from '../../../services/dashboard/workspace-members.api';

/* ==========================================
   DATE FORMATTING
   ========================================== */

function formatTime(value) {
  if (!value) return '';

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString();
}

/* ==========================================
   HANDOVER TIMELINE LABELS
   ========================================== */

function markerText(event) {
  const actor =
    event.actor_name || 'A team member';

  switch (event.type) {
    case 'requested':
      return 'Customer requested a team member.';

    case 'accepted':
      return `${actor} accepted the handover.`;

    case 'released':
      return `${actor} returned the conversation to AI.`;

    case 'cancelled':
      return 'Customer cancelled the handover request.';

    case 'timeout':
      return 'No team member accepted. Conversation returned to AI.';

    case 'idle_release':
      return 'Human session ended due to inactivity. AI resumed.';

    case 'visitor_left':
      return 'Customer ended the human chat. AI resumed.';

    default:
      return null;
  }
}

/* ==========================================
   GROUP HANDOVER EVENTS BY MESSAGE

   Events are not ordinary messages.
   Do not modify message sequence numbers.
   ========================================== */

export function groupHandoverEvents(
  events,
  messages
) {
  const groups = new Map();
  const seen = new Set();

  const rows = [...messages]
    .filter(message =>
      Number.isFinite(
        Number(message.seq)
      )
    )
    .sort(
      (a, b) =>
        Number(a.seq) - Number(b.seq)
    );

  const ordered = Array.isArray(events)
    ? [...events].sort(
        (a, b) =>
          Number(a.at_seq || 0) -
            Number(b.at_seq || 0) ||

          String(a.at || '')
            .localeCompare(
              String(b.at || '')
            )
      )
    : [];

  for (const event of ordered) {

    if (!markerText(event)) {
      continue;
    }

    const eventKey = [
      event.type,
      event.at,
      event.at_seq,
      event.actor_user_id,
    ].join(':');

    if (seen.has(eventKey)) {
      continue;
    }

    seen.add(eventKey);

    const sequence =
      Number(event.at_seq || 0);

    let target = null;

    if (rows.length) {

      const latest =
        Number(
          rows[rows.length - 1].seq
        );

      /*
       * A marker may arrive before its
       * corresponding message is loaded.
       */

      if (sequence > latest) {
        continue;
      }

      for (const message of rows) {
        if (
          Number(message.seq) <= sequence &&
          sequence !== 0
        ) {
          target = message.id;
        }
      }
    }

    if (!groups.has(target)) {
      groups.set(target, []);
    }

    groups.get(target).push({
      ...event,
      eventKey,
    });
  }

  return groups;
}

/* ==========================================
   CENTERED HANDOVER TIMELINE MARKERS
   ========================================== */

export function HandoverMarkers({
  events,
}) {
  if (
    !Array.isArray(events) ||
    !events.length
  ) {
    return null;
  }

  return (
    <div className="si-handover-markers">

      {events.map(event => (
        <div
          className="si-handover-marker"
          key={event.eventKey}
        >
          <MessageCircle size={13} />

          <div>
            <span>
              {markerText(event)}
            </span>

            {formatTime(event.at) && (
              <small>
                {formatTime(event.at)}
              </small>
            )}
          </div>
        </div>
      ))}

    </div>
  );
}

/* ==========================================
   HANDOVER CONTEXT
   ========================================== */

export function HandoverContext({
  detail,
}) {
  const mode =
    detail?.control_mode;

  if (
    mode !== 'awaiting_human' &&
    mode !== 'human_active'
  ) {
    return null;
  }

  const waiting =
    mode === 'awaiting_human';

  const context =
    detail.handover_context;

  return (
    <section
      className={
        `si-handover-context ${
          waiting ? 'is-waiting' : ''
        }`
      }
    >

      <div className="si-handover-heading">

        {waiting
          ? <Clock3 size={19} />
          : <UserRound size={19} />}

        <div>

          <strong>
            {waiting
              ? 'Waiting for a team member'
              : 'Human mode active'}
          </strong>

          {detail.handover_requested_at && (
            <small>
              Requested:
              {' '}
              {formatTime(
                detail.handover_requested_at
              )}
            </small>
          )}

          {!waiting &&
            detail.handover_accepted_at && (
              <small>
                Accepted:
                {' '}
                {formatTime(
                  detail.handover_accepted_at
                )}
              </small>
            )}

        </div>

      </div>

      {context?.reason && (
        <p>
          <strong>Reason: </strong>

          {context.reason}
        </p>
      )}

      {context?.summary && (
        <p>
          <strong>Summary: </strong>

          {context.summary}
        </p>
      )}

      {Array.isArray(context?.items) &&
        context.items.length > 0 && (
          <div className="si-handover-items">

            <strong>Referenced items</strong>

            {context.items.map(
              (item, index) => (
                <div key={index}>

                  <span>
                    {item.name || 'Item'}
                  </span>

                  {item.qty != null && (
                    <span>
                      × {item.qty}
                    </span>
                  )}

                </div>
              )
            )}

          </div>
        )}

      {waiting && (
        <small>
          Customer messages are stored while
          waiting. The AI resumes automatically
          if the handover times out.
        </small>
      )}

    </section>
  );
}

/* ==========================================
   ASSIGNMENT PICKER
   ========================================== */

export function AssignmentPicker({
  currentId,
  userId,
  canManage,
  disabled,
  onSelect,
}) {
  const [members, setMembers] =
    useState([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  const [reload, setReload] =
    useState(0);

  useEffect(() => {
    let active = true;

    const controller =
      new AbortController();

    setMembers([]);
    setLoading(true);
    setError('');

    workspaceMembersApi
      .assignable({
        signal: controller.signal,
      })

      .then(items => {
        if (active) {
          setMembers(items);
        }
      })

      .catch(failure => {
        if (
          active &&
          !controller.signal.aborted
        ) {
          setError(
            failure.message ||
            'Unable to load team members.'
          );
        }
      })

      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };

  }, [userId, reload]);

  /*
   * Managers can assign any active member.
   * Agents can only claim unassigned chats
   * for themselves.
   */

  const options = canManage
    ? members
    : members.filter(
        member =>
          member.id === userId
      );

  const currentOutsideList =
    Boolean(currentId) &&
    !options.some(
      member =>
        member.id === currentId
    );

  return (
    <div className="si-assignment-picker">

      <label>

        <span>
          <UserRound size={14} />

          Assign to
        </span>

        <select
          value={currentId || ''}

          disabled={
            disabled ||
            loading ||
            Boolean(error)
          }

          aria-label="Assign conversation"

          onChange={event => {
            const next =
              event.target.value;

            if (
              next === (currentId || '')
            ) {
              return;
            }

            if (
              next &&
              !options.some(
                member =>
                  member.id === next
              )
            ) {
              return;
            }

            if (!canManage && !next) {
              return;
            }

            onSelect(next);
          }}
        >

          <option value="">
            Unassigned
          </option>

          {currentOutsideList && (
            <option
              value={currentId}
              disabled
            >
              Current assignee
              (not available in list)
            </option>
          )}

          {options.map(member => (
            <option
              key={member.id}
              value={member.id}
            >
              {member.label}

              {member.id === userId
                ? ' — You'
                : ''}
            </option>
          ))}

        </select>

      </label>

      <button
        type="button"

        className="dp-secondary-button"

        aria-label="Refresh assignable members"

        disabled={
          disabled || loading
        }

        onClick={() =>
          setReload(value => value + 1)
        }
      >
        <RefreshCw size={14} />
      </button>

      {loading && (
        <small role="status">
          Loading active team members…
        </small>
      )}

      {error && (
        <small
          className="si-assignment-error"
          role="alert"
        >
          {error}
        </small>
      )}

    </div>
  );
}