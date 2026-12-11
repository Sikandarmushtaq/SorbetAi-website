
import '../dashboard/pages/BrainPage.css';
import './AdminPlatformBrainPage.css';
import { useAdminToast } from '../../components/admin/AdminToastProvider';
import { platformApi, getPlatformWorkspace } from '../../services/admin/platformBrain/platform.api';
import { brainSetupApi } from '../../services/admin/platformBrain/brain-setup.api';
import { brainOverviewApi, brainConfigApi } from '../../services/admin/platformBrain/brain-overview.api';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  useSearchParams,
} from 'react-router-dom';

import * as Lucide from 'lucide-react';

import {
  PageHeader,
  Modal,
} from '../../components/dashboard/common/DashboardUI';

import { businessHoursApi } from '../../services/admin/platformBrain/business-hours.api.js';
import { bookingRulesApi } from '../../services/admin/platformBrain/booking-rules.api.js';
import { closedDatesApi } from '../../services/admin/platformBrain/closed-dates.api.js';
import { staffApi } from '../../services/admin/platformBrain/staff.api.js';
import { locationsApi } from '../../services/admin/platformBrain/locations.api.js';
import { knowledgeApi } from '../../services/admin/platformBrain/knowledge.api.js';
import { DashboardPagination } from '../../components/dashboard/common/DashboardControls';
import { testAiApi } from '../../services/admin/platformBrain/test-ai.api.js';

import CommerceMessageBlocks from '../../components/dashboard/common/CommerceMessageBlocks';

const testChannelName = channel =>
  channel === 'whatsapp'
    ? 'WhatsApp'
    : channel === 'webchat'
      ? 'Website Chat'
      : 'Channel not reported';

const supportedTestChannel = channel =>
  channel === 'webchat';

const mapTestMessage = item => ({
  role:
    item.role === 'customer' ||
    item.role === 'user'
      ? 'user'
      : 'assistant',

  text:
    item.content ||
    item.text ||
    (
      item.status === 'processing'
        ? 'Answer processing…'
        : item.status === 'failed'
          ? 'Answer was not completed.'
          : ''
    ),

  id: item.id,

  answer_status: item.answer_status,

  error_code: item.error_code,

  request_preview:
    item.request_preview || null,

  blocks:
    Array.isArray(item.blocks)
      ? item.blocks
      : [],
});

// Safe icons: undefined Lucide exports will not crash React.
function Icon({ name, size = 17, ...props }) {
  const Component = Lucide[name];

  return Component
    ? <Component size={size} {...props} />
    : <span aria-hidden="true">◆</span>;
}

const brainTabs = [
  ['What AI Knows', 'what-ai-knows', 'Eye'],
  ['Setup', 'setup', 'SlidersHorizontal'],
  ['Hours & Staff', 'hours-staff', 'Users'],
  ['Locations', 'locations', 'MapPin'],
  ['Knowledge', 'knowledge', 'BookOpen'],
  ['Platform Profile', 'platform-profile', 'Building2'],
  ['Test AI', 'test-ai', 'Bot'],
];

const knowledgeTabs = [
  ['FAQs', 'BookOpen'],
  ['Promotions', 'Tag'],
  ['Documents', 'FileText'],
  ['Website', 'Globe'],
  ['Chat Training', 'MessageSquare'],
];

const weekDays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const initialSetup = {
  business_name: '',
  industry: '',
  whatsapp_number: '',
  business_address: '',
  business_phone: '',
  address: '',
  timezone: '',
  business_description: '',
  agent_name: 'Assistant',
  agent_gender: 'Not set',
  reply_language: 'Automatic',
  tone: 'Friendly',
  reply_length: 'Medium',
  custom_instructions: '',
  goodbye_message: '',
  stock_display: '',
};

const initialRules = {
  offer_time: "Each service's own length",
  booking_gap: 'No gap',
  minimum_notice: 'No minimum',
  book_ahead: 'No limit',
  concurrent_customers: '1',
};

const initialStaff = {
  name: '',
  role: '',
  phone: '',
  hours_mode: 'business',
  location_id: '',
  is_active: true,
  custom_hours: [],
};

const initialLocation = {
  name: '', address: '', phone: '', notes: '',
  timezone: '', hours_type: 'same_as_business', is_primary: false,
};

const initialEditor = {
  question: '',
  answer: '',
  title: '',
  content: '',
  valid_until: '',
  website_url: '',
  document_title: '',
  document_description: '',
  share_on_whatsapp: false,
  is_active: true,
};

function isConfigured(api) {
  return typeof api?.isConfigured !== 'function'
    || api.isConfigured();
}

function getError(error) {
  const fieldMessages = Array.isArray(error?.errors)
    ? error.errors.filter(item => item?.message).map(item => item.field ? `${String(item.field).replaceAll('_', ' ')}: ${item.message}` : item.message)
    : [];
  return fieldMessages.join(' · ') || error?.message || 'The request could not be completed.';
}

const STREAM_PROGRESS = {
  accepted: 'Message received…',
  thinking: 'Thinking…',
  searching_knowledge: 'Searching your knowledge…',
  checking_hours: 'Checking opening hours…',
  listing_locations: 'Checking locations…',
  recording_handover: 'Checking handover…',
  reading_configuration: 'Reading your AI setup…',
  reading_attachment: 'Reading your attachment…',
  preparing_proposal: 'Preparing changes for your approval…',
  checking_answer: 'Checking the answer…',
  repairing: 'Double-checking the answer…',
};

function shouldRetryAsJson(error) {
  // Older backend deployments may have JSON messaging but not SSE yet.
  // Also resume a disconnected stream using the SAME client_message_id.
  return error?.code === 'STREAM_INTERRUPTED' ||
    (error?.status === 404 && ['NOT_FOUND_404', 'HTTP_ERROR'].includes(error?.code));
}

async function recoverChatResult(jsonMessage, onWaiting) {
  let response = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    response = await jsonMessage();
    if (response?.reply) return response;
    onWaiting?.('Finishing the previous answer…');
    if (attempt < 7) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  return response;
}

const timezones = (() => {
  const defaults = ['Asia/Karachi', 'Asia/Dubai', 'Europe/London', 'America/New_York'];
  try {
    const all = Intl.supportedValuesOf?.('timeZone') || [];
    return [...new Set([...defaults, ...all])].sort();
  } catch { return defaults; }
})();

const minuteOfDay = (value) => {
  const text = String(value || '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) return null;
  const [hour, minute] = text.split(':').map(Number);
  return hour * 60 + minute;
};

const hoursAsPayload = (rows) => {
  if (!Array.isArray(rows) || rows.length !== 7 || new Set(rows.map(row => row.day)).size !== 7 || weekDays.some(day => !rows.some(row => row.day === day))) {
    throw new Error('Provide each of the seven weekdays exactly once.');
  }
  const intervals = [];
  const schedule = weekDays.map((day, index) => {
    const row = rows.find(item => item.day === day);
    const closed = !row.enabled;
    const allDay = !closed && Boolean(row.is_24_hours);
    const open = closed || allDay ? null : shortTime(row.start_time);
    const close = closed || allDay ? null : shortTime(row.end_time);
    const breaks = closed ? [] : (row.breaks || []).map(item => ({ start_time: shortTime(item.start_time), end_time: shortTime(item.end_time) }));
    if (!closed) {
      const start = allDay ? 0 : minuteOfDay(open);
      let end = allDay ? 1440 : minuteOfDay(close);
      if (start === null || end === null || start === end) throw new Error(`${day}: opening and closing times must be valid and different.`);
      if (end < start) end += 1440;
      if (breaks.length > 5) throw new Error(`${day}: maximum five breaks allowed.`);
      const ranges = breaks.map(({start_time, end_time}) => {
        let a = minuteOfDay(start_time), b = minuteOfDay(end_time);
        if (a === null || b === null || a === b) throw new Error(`${day}: each break needs valid, different times.`);
        if (a < start) a += 1440;
        if (b < a) b += 1440;
        if (b < a) b += 1440;
        if (a < start || a >= end || b > end || b <= a) throw new Error(`${day}: breaks must be inside the shift.`);
        return [a,b];
      }).sort((a,b) => a[0] - b[0]);
      if (ranges.some((range,i) => i > 0 && range[0] < ranges[i-1][1])) throw new Error(`${day}: breaks cannot overlap.`);
      intervals.push([index * 1440 + start, index * 1440 + end, day]);
    }
    return { day_of_week: day.toLowerCase(), is_closed: closed, is_24_hours: allDay, open_time: open, close_time: close, breaks };
  });
  const weekMinutes = 7 * 1440;
  for (let i=0; i<intervals.length; i+=1) {
    for (let j=i+1; j<intervals.length; j+=1) {
      const [a,b,day] = intervals[i], [c,d,other] = intervals[j];
      if ([-weekMinutes,0,weekMinutes].some(offset => a < d+offset && c+offset < b)) throw new Error(`${day} and ${other}: opening hours overlap.`);
    }
  }
  return {schedule};
};

const ruleLabels = {
  offer_time: {
    service_length: "Each service's own length", first_available: 'First available',
    '15_min': '15 minutes', '30_min': '30 minutes', '60_min': '60 minutes',
  },
};
function rulesFromApi(data) {
  return {
    offer_time: ruleLabels.offer_time[data?.offer_time] || data?.offer_time || initialRules.offer_time,
    booking_gap: data?.gap_between_appointments ? `${data.gap_between_appointments} minutes` : 'No gap',
    minimum_notice: data?.minimum_notice_hours ? `${data.minimum_notice_hours} hour${data.minimum_notice_hours === 1 ? '' : 's'}` : 'No minimum',
    book_ahead: data?.how_far_ahead_days ? `${data.how_far_ahead_days} days` : 'No limit',
    concurrent_customers: String(data?.customers_at_same_time ?? 1),
  };
}
function rulesAsPayload(form) {
  const match = Object.entries(ruleLabels.offer_time).find(([, label]) => label === form.offer_time);
  return {
    offer_time: match?.[0] || form.offer_time || 'service_length',
    gap_between_appointments: parseInt(form.booking_gap, 10) || 0,
    minimum_notice_hours: parseInt(form.minimum_notice, 10) || 0,
    how_far_ahead_days: parseInt(form.book_ahead, 10) || 0,
    customers_at_same_time: Number(form.concurrent_customers) || 1,
  };
}

function WeeklyHoursEditor({ rows, setRows, disabled = false }) {
  const changeDay = (name, key, value) => setRows((previous) => previous.map((row) =>
    row.day === name ? { ...row, [key]: value } : row
  ));
  return (
    <div className="bb2-brain-custom-hours">
      {rows.map((day) => (
        <div className="bb2-brain-custom-day" key={day.day}>
          <label className="bb2-checkbox">
            <input type="checkbox" checked={Boolean(day.enabled)} disabled={disabled}
              onChange={(event) => changeDay(day.day, 'enabled', event.target.checked)} />
            {day.day}
          </label>
          {day.enabled ? <>
            <label className="bb2-checkbox">
              <input type="checkbox" checked={Boolean(day.is_24_hours)} disabled={disabled}
                onChange={(event) => changeDay(day.day, 'is_24_hours', event.target.checked)} />24 h
            </label>
            {!day.is_24_hours && <>
              <input type="time" className="bb2-control" disabled={disabled} value={day.start_time || ''}
                onChange={(event) => changeDay(day.day, 'start_time', event.target.value)} />
              <span>to</span>
              <input type="time" className="bb2-control" disabled={disabled} value={day.end_time || ''}
                onChange={(event) => changeDay(day.day, 'end_time', event.target.value)} />
              <small>{day.start_time && day.end_time && day.end_time < day.start_time ? "Closes next day" : "Closes same day"}</small>
            </>}
            <div className="bb2-breaks">
              {(day.breaks || []).map((item, index) => <div key={index}>
                <span>Break</span>
                <input type="time" className="bb2-control" aria-label={`${day.day} break start`} disabled={disabled} value={shortTime(item.start_time)} onChange={event => changeDay(day.day,'breaks',day.breaks.map((entry,i)=>i===index?{...entry,start_time:event.target.value}:entry))}/>
                <input type="time" className="bb2-control" aria-label={`${day.day} break end`} disabled={disabled} value={shortTime(item.end_time)} onChange={event => changeDay(day.day,'breaks',day.breaks.map((entry,i)=>i===index?{...entry,end_time:event.target.value}:entry))}/>
                <button type="button" className="bb2-soft-button" disabled={disabled} onClick={()=>changeDay(day.day,'breaks',day.breaks.filter((_,i)=>i!==index))}>Remove break</button>
              </div>)}
              <button type="button" className="bb2-soft-button" disabled={disabled || (day.breaks || []).length >= 5} onClick={()=>changeDay(day.day,'breaks',[...(day.breaks||[]),{start_time:'',end_time:''}])}>Add break</button>
            </div>
          </> : <span className="bb2-muted">Closed</span>}
        </div>
      ))}
      <small className="bb2-muted">All seven days are saved. Overnight closing times are inferred automatically.</small>
    </div>
  );
}


function records(response, key) {
  if (Array.isArray(response)) return response;

  const result =
    response?.[key] ||
    response?.items ||
    response?.results ||
    [];

  return Array.isArray(result) ? result : [];
}

const DOCUMENT_PROCESSING_STATUSES = new Set([
  'pending', 'queued', 'uploaded', 'processing', 'extracting',
  'chunking', 'indexing',
]);

function isDocumentProcessing(item) {
  const detail = String(item?.status_detail || '').toLowerCase();
  return DOCUMENT_PROCESSING_STATUSES.has(String(item?.status || '').toLowerCase()) ||
    detail === 'retry_scheduled' || detail === 'waiting_for_provider';
}

function knowledgeStatusText(item) {
  if (item?.ai_ready === true) return 'AI ready';
  const labels = {
    queued: 'Waiting for processing', pending: 'Waiting for processing',
    processing: 'Preparing knowledge', extracting: 'Extracting content',
    chunking: 'Preparing sections', indexing: 'Indexing knowledge',
    retry_scheduled: 'Will retry automatically', waiting_for_provider: 'Waiting for AI provider',
    provider_not_configured: 'AI processing is not configured', failed: 'Processing failed',
    needs_review: 'Needs review', awaiting_approval: 'Not approved',
    section_not_applicable: 'Section marked not applicable', promotion_inactive: 'Promotion inactive or expired',
    ready: 'Processed; not currently available to AI',
  };
  return labels[item?.status_detail] || labels[item?.status] || 'Status unavailable';
}

function describeDocumentStatus(item) {
  if (item?.ai_ready === true) return 'AI ready — approved and usable';
  const status = String(item?.status || 'pending').replaceAll('_', ' ');
  const explanation = {
    retry_scheduled: 'Temporary processing issue — retry scheduled',
    waiting_for_provider: 'AI provider unavailable — waiting to retry',
    provider_not_configured: 'AI processing is not configured on the server',
    awaiting_approval: 'This document version needs approval',
    section_not_applicable: 'Documents are disabled in AI knowledge',
  };
  const details = [explanation[item?.status_detail] || status];
  if (item?.status_detail && item.status_detail !== item.status && !explanation[item.status_detail]) {
    details.push(item.status_detail.replaceAll('_', ' '));
  }
  if (item?.error_message) details.push(item.error_message);
  if (item?.approval_status && item.approval_status !== 'approved') {
    details.push(`Approval: ${item.approval_status}`);
  }
  return details.join(' · ');
}

// Open the tab during the click gesture, before the signed-link API resolves.
// This avoids browsers silently blocking a window.open() after an awaited call.
async function openPrivateDocument(getSignedLink, onError) {
  const popup = window.open('about:blank', '_blank');
  if (popup) popup.opener = null;
  try {
    const result = await getSignedLink();
    if (!result?.url) throw new Error('The backend did not return a download URL.');
    const link = new URL(result.url);
    const isLocalDev = link.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(link.hostname);
    if (link.protocol !== 'https:' && !isLocalDev) {
      throw new Error('The backend returned an unsafe document URL.');
    }
    if (popup && !popup.closed) {
      popup.location.replace(link.href);
    } else {
      // Some browsers block the initial new tab. Open in this tab as a fallback.
      window.location.assign(link.href);
    }
  } catch (error) {
    if (popup && !popup.closed) popup.close();
    onError?.(error);
  }
}

function shortTime(value) {
  return value ? String(value).slice(0, 5) : '';
}

function normaliseHours(response) {
  const source =
    response?.schedule ||
    response?.days ||
    response?.weekly_hours ||
    response?.hours ||
    response ||
    [];

  const rows = Array.isArray(source)
    ? source
    : Object.entries(source).map(([day, data]) => ({
        day,
        ...(data || {}),
      }));

  return weekDays.map((day) => {
    const match = rows.find(
      (item) =>
        String(item.day || item.day_of_week || item.name).toLowerCase()
        === day.toLowerCase()
    ) || {};

    return {
      day,
      enabled:
        match.enabled ??
        match.is_open ??
        (match.is_closed === false),
      is_24_hours: Boolean(
        match.is_24_hours || match.all_day
      ),
      closes_next_day: Boolean(match.closes_next_day),
      start_time: shortTime(
        match.start_time ||
        match.open_time ||
        match.open
      ),
      end_time: shortTime(
        match.end_time ||
        match.close_time ||
        match.close
      ),
      breaks: Array.isArray(match.breaks)
        ? match.breaks
        : [],
    };
  });
}

function Field({ title, hint, wide = false, children }) {
  return (
    <label className={`bb2-field ${wide ? 'wide' : ''}`}>
      <span>{title}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

function SelectField({ value, onChange, choices, disabled = false }) {
  return (
    <select
      className="bb2-control"
      value={value ?? ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {choices.map((choice) => {
        const [key, label] = Array.isArray(choice)
          ? choice
          : [choice, choice];

        return (
          <option key={key} value={key}>
            {label}
          </option>
        );
      })}
    </select>
  );
}

function InfoCard({ title, children }) {
  return (
    <aside className="bb2-brain-info">
      <div>
        <Icon name="Info" size={16} />
        <strong>{title}</strong>
      </div>
      <p>{children}</p>
    </aside>
  );
}

function ChatPanel({
  heading,
  subheading,
  emptyText,
  suggestions = [],
  messages,
  sending,
  text,
  setText,
  submit,
  reset,
  disabled = false,
  tokenNotice = '',
  progress = '',
  attachment,
  onAttachment,
  allowVoice = false,
  showCommerce = false,
}) {
  const scrollRef = useRef(null);
  const fileRef = useRef(null);
  const speechRef = useRef(null);

  const [voiceError, setVoiceError] = useState('');

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop =
        scrollRef.current.scrollHeight;
    }
  }, [messages, sending]);

  useEffect(() => {
    return () => {
      speechRef.current?.stop();
    };
  }, []);

  const startVoice = () => {
    const Recognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!Recognition) {
      setVoiceError(
        'Voice typing is not supported in this browser.'
      );
      return;
    }

    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;

      setText((current) =>
        `${current} ${transcript}`.trim()
      );
    };

    recognition.onerror = (event) => {
      setVoiceError(`Voice input failed: ${event.error}`);
    };

    speechRef.current = recognition;
    recognition.start();
  };

  // Brain Assistant supports an attachment without typed text.
  // The Test AI composer (which has no onAttachment) is unchanged.
  const canSend = Boolean(text.trim() || (onAttachment && attachment));

  return (
    <section
      className={`bb2-chat ${
        heading ? 'bb2-chat-assistant' : 'bb2-chat-test'
      }`}
    >
      {heading && (
        <header className="bb2-chat-header">
          <span className="bb2-chat-mark">
            <Icon name="Sparkles" size={19} />
          </span>

          <div>
            <strong>{heading}</strong>
            <small>{subheading}</small>
          </div>

          <button
            type="button"
            title="Reset conversation"
            aria-label="Reset conversation"
            onClick={reset}
            disabled={sending || disabled}
          >
            <Icon name="RotateCcw" size={17} />
          </button>
        </header>
      )}

      <div
        className="bb2-chat-messages"
        ref={scrollRef}
        aria-live="polite"
      >
        {messages.length === 0 && (
          <div className="bb2-chat-welcome">
            <Icon
              name={heading ? 'Sparkles' : 'Bot'}
              size={28}
            />

            <p>{emptyText}</p>

            {suggestions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => setText(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {messages.map((message, index) => (
          <div
            key={`${message.role}-${index}`}
            className={`bb2-chat-bubble ${message.role}`}
          >
            {message.text}

            {showCommerce &&
              message.role === 'assistant' && (
                <CommerceMessageBlocks
                  blocks={message.blocks}
                  mode="test"
                />
              )}

            {message.request_preview && (
              <aside className="kr-test-preview" aria-label="Test AI request preview">
                <strong>{message.request_preview.stage === 'would_create' ? 'This test would create a request' :
                  message.request_preview.stage === 'needs_confirmation' ? 'Waiting for customer confirmation' :
                  'Collecting request details'}</strong>
                <span>{message.request_preview.request_type || 'Customer request'} — Test mode only; nothing is saved.</span>
                {(message.request_preview.fields || []).map((field, index) => (
                  <span key={`${field.label || index}-${index}`}>{field.label || 'Detail'}: {field.value || 'Not collected yet'}</span>
                ))}
                {message.request_preview.summary && <span>{message.request_preview.summary}</span>}
              </aside>
            )}
          </div>
        ))}

        {sending && (
          <div
            className="bb2-chat-typing"
            role="status"
          >
            <span />
            <span />
            <span />
            {progress || 'Thinking…'}
          </div>
        )}
      </div>

      {tokenNotice && (
        <div className="bb2-tokens">
          {tokenNotice}
          
        </div>
      )}

      {attachment && (
        <div className="bb2-chat-attachment">
          {attachment.name}

          <button
            type="button"
            onClick={() => onAttachment?.(null)}
          >
            Remove
          </button>
        </div>
      )}

      {voiceError && (
        <small
          className="bb2-chat-error"
          role="alert"
        >
          {voiceError}
        </small>
      )}

      <form
        className="bb2-chat-compose"
        onSubmit={submit}
      >
        {onAttachment && (
          <>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(event) => {
                onAttachment(event.target.files?.[0] || null);
                // Selecting the same file again must still fire onChange.
                event.target.value = '';
              }}
            />

            <button
              type="button"
              title="Attach file"
              aria-label="Attach file"
              disabled={disabled || sending}
              onClick={() => fileRef.current?.click()}
            >
              <Icon name="Paperclip" size={18} />
            </button>
          </>
        )}

        <input
          maxLength={20000}
          value={text}
          onChange={(event) =>
            setText(event.target.value)
          }
          placeholder={
            heading
              ? 'Message the assistant…'
              : 'Type a message as a customer would…'
          }
          disabled={disabled || sending}
        />

        <button
          type={canSend ? 'submit' : 'button'}
          disabled={disabled || sending || (!canSend && !allowVoice)}
          aria-label={canSend ? 'Send message or attachment' : 'Voice typing'}
          onClick={!canSend && allowVoice ? startVoice : undefined}
        >
          <Icon
            name={canSend ? 'Send' : allowVoice ? 'Mic' : 'Send'}
            size={17}
          />
        </button>
      </form>
    </section>
  );
}

// Crawler V3: use backend-owned status and coverage; missing fields are normal
// for older crawls. Never infer readiness from status alone.
const CRAWLER_RUNNING = new Set(['pending', 'extracting', 'chunking', 'indexing']);

function isWebsiteProcessing(website) {
  if (!website || website.status_detail === 'provider_not_configured') return false;
  return CRAWLER_RUNNING.has(website.status) ||
    ['retry_scheduled', 'waiting_for_provider'].includes(website.status_detail);
}

function readableDate(value) {
  if (!value) return 'Not yet crawled';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

function websiteStatusText(website) {
  if (!website?.url || website.status === 'not_connected') return 'Not connected';
  const detail = website.status_detail;
  if (detail === 'provider_not_configured') return 'Crawler processing is not configured';
  if (detail === 'retry_scheduled' || detail === 'waiting_for_provider') return 'Waiting to retry';
  if (website.ai_ready === true) return 'AI ready';
  if (website.status === 'needs_review') return 'Needs review';
  if (website.status === 'failed') return 'Crawl failed';
  if (isWebsiteProcessing(website)) return 'Processing website…';
  return 'Not AI ready';
}

function SafeSource({ url, children }) {
  let target = null;
  try {
    const parsed = new URL(String(url || ''));
    if (['https:', 'http:'].includes(parsed.protocol)) target = parsed.href;
  } catch { /* URLs from a crawl may be incomplete; render as text */ }
  return target
    ? <a href={target} target="_blank" rel="noopener noreferrer">{children || url}</a>
    : <span>{children || url || 'Unknown source'}</span>;
}

function WebsiteCoverageDetails({ coverage }) {
  if (!coverage || typeof coverage !== 'object') {
    return <p className="bb2-muted">Crawl coverage is not available yet. Refresh after processing.</p>;
  }
  const duplicates = coverage.duplicates || {};
  const skipped = coverage.skipped || {};
  const conflicts = Array.isArray(coverage.conflicts) ? coverage.conflicts : [];
  const failedPages = Array.isArray(coverage.failed_pages) ? coverage.failed_pages : [];
  const missingPages = Array.isArray(coverage.missing_important_pages) ? coverage.missing_important_pages : [];
  const documentsFound = Array.isArray(coverage.documents_found) ? coverage.documents_found : [];
  const facts = coverage.facts || {};
  const metrics = [
    ['Pages read', coverage.pages_indexed ?? 0],
    ['Pages attempted', coverage.pages_attempted ?? 0],
    ['Business pages', coverage.important_pages_indexed ?? 0],
    ['Broken links', coverage.broken_links ?? 0],
    ['Unchanged pages', coverage.pages_unchanged ?? 0],
    ['Structured values', coverage.structured_facts_indexed ?? 0],
  ];
  return <div className="bb2-crawler-coverage">
    <div className="bb2-crawler-metrics">
      {metrics.map(([label,value]) => <div className="bb2-crawler-stat" key={label}><strong>{value}</strong><small>{label}</small></div>)}
    </div>
    {coverage.javascript_only && <div className="bb2-crawler-alert">
      <strong>JavaScript-only website</strong>
      <p>Only accessible structured data and metadata may have been read. Add FAQs or documents for missing information.</p>
    </div>}
    {coverage.limit_reached && <p className="bb2-crawler-alert">Crawl limit reached{coverage.limit_reason ? `: ${coverage.limit_reason}` : '.'}</p>}
    {coverage.primary_language && <p className="bb2-muted">Primary language: {coverage.primary_language} · Alternate-language pages skipped: {coverage.language_alternates ?? 0}</p>}
    <div className="bb2-crawler-two-col">
      <section className="bb2-crawler-detail-card">
        <h4>Duplicates skipped (not errors)</h4>
        <p>Duplicate pages: {duplicates.duplicate_page ?? 0} · Similar pages: {duplicates.near_duplicate ?? skipped.near_duplicate ?? 0} · Query variants: {duplicates.query_variant ?? skipped.query_variant ?? 0} · Duplicate content: {duplicates.duplicate_content ?? 0}</p>
        <p>Blocked by robots.txt: {skipped.blocked_by_robots ?? 0}</p>
      </section>
      <section className="bb2-crawler-detail-card">
        <h4>Changes and gaps</h4>
        <p>Held conflicting lines: {coverage.held ?? 0}</p>
        <p>Price changes: {coverage.changes?.prices ?? 0} · Phone changes: {coverage.changes?.phones ?? 0} · Hours changes: {coverage.changes?.hours ?? 0}</p>
        {coverage.changes?.detected_at && <small>Detected {readableDate(coverage.changes.detected_at)}</small>}
      </section>
    </div>
    {conflicts.length > 0 && <section className="bb2-crawler-warning-group">
      <h4>Website contradictions ({conflicts.length})</h4>
      <p className="bb2-muted">Held values are excluded from AI knowledge. Fix the website or use a verified owner correction.</p>
      {conflicts.map((conflict,i) => <article key={`${conflict.kind || 'conflict'}-${i}`} className="bb2-crawler-conflict">
        <strong>{conflict.subject || conflict.kind || 'Conflicting information'} — {conflict.resolution === 'held' ? 'Not used by AI' : conflict.resolution === 'visible_wins' ? 'Visible page text wins' : 'Flagged for review'}</strong>
        {(Array.isArray(conflict.values) ? conflict.values : []).map((val,j) => <p key={j}>
          <span>{val.value || 'Unknown value'}</span> <small>({val.source || 'website'})</small>{val.url && <> · <SafeSource url={val.url}>Source page</SafeSource></>}
        </p>)}
      </article>)}
    </section>}
    {(missingPages.length > 0 || failedPages.length > 0) && <section className="bb2-crawler-warning-group">
      <h4>Pages needing attention</h4>
      {missingPages.map((entry,i) => <p key={`missing-${i}`}>Missing business page: {typeof entry === 'string' ? entry : entry?.url || entry?.title || 'Unknown page'}</p>)}
      {failedPages.map((entry,i) => <p key={`failed-${i}`}>Failed page: {typeof entry === 'string' ? entry : entry?.url || entry?.reason || 'Unknown page'}</p>)}
    </section>}
    {documentsFound.length > 0 && <section className="bb2-crawler-detail-card">
      <h4>PDFs discovered ({documentsFound.length})</h4>
      <p className="bb2-muted">Imported PDFs appear separately in Knowledge → Documents. Discovery alone does not prove an import succeeded.</p>
      {documentsFound.map((doc,i) => <p key={i}><SafeSource url={doc.url}>{doc.title || doc.url || 'PDF'}</SafeSource></p>)}
    </section>}
    {(facts.phones?.length > 0 || facts.emails?.length > 0 || facts.addresses?.length > 0 || facts.hours) && <details className="bb2-crawler-facts">
      <summary>Published website facts</summary>
      {['phones','emails','addresses'].map((type) => (Array.isArray(facts[type]) ? facts[type] : []).map((fact,i) =>
        <p key={`${type}-${i}`}><strong>{type}:</strong> {fact.value || '—'} {fact.source && <small>({fact.source})</small>}</p>
      ))}
      {facts.hours && <p><strong>Website hours:</strong> {Object.entries(facts.hours).map(([day,hours]) => `${day}: ${hours}`).join(' · ')}</p>}
    </details>}
  </div>;
}

function WebsiteCrawlerDetails({ website, notify, onReview, refreshVersion }) {
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!website?.url || website.status === 'not_connected') { setItem(null); setError(''); return undefined; }
    let active = true;
    setLoading(true);
    setItem(null);
    setError('');
    const load = async () => {
      try {
        const list = await knowledgeApi.items({ source_type: 'website', page_size: 10 });
        const found = (Array.isArray(list?.items) ? list.items : []).find((entry) => entry.source_type === 'website');
        const data = found?.id || found?.item_id ? await knowledgeApi.item(found.id || found.item_id) : null;
        if (active) { setItem(data); setError(''); }
      } catch (failure) { if (active) setError(getError(failure)); }
      finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [website?.url, website?.status, website?.last_crawled_at, refreshVersion]);
  if (!website?.url || website.status === 'not_connected') return null;
  return <section className="bb2-crawler-insights" aria-label="Website crawler details">
    <div className="bb2-crawler-section-heading">
      <h3>Website coverage &amp; review</h3>
      {item && <button type="button" className="bb2-soft-button" onClick={() => onReview(item)}>
        <Icon name="ListChecks" size={15}/> Review extracted pages
      </button>}
    </div>
    {loading && <p className="bb2-muted">Loading website crawl coverage…</p>}
    {error && <p className="bb2-error" role="alert">{error}</p>}
    {item ? <>
      <p className="bb2-muted">Knowledge version {item.source_version ?? '—'} · Approval: {item.approval_status || 'Unknown'}</p>
      <WebsiteCoverageDetails coverage={item.coverage}/>
    </> : !loading && !error ? <p className="bb2-muted">The crawler has not registered a knowledge item yet. Refresh after processing.</p> : null}
  </section>;
}

function ReviewPageBlocks({ blocks, held = false }) {
  if (!Array.isArray(blocks) || !blocks.length) return null;
  return <div className={held ? 'bb2-crawler-held-blocks' : 'bb2-crawler-trusted-blocks'}>
    <strong>{held ? 'Not used by AI — held conflicting text' : 'Extracted content (usable only when AI ready)'}</strong>
    {blocks.map((block,index) => <div key={index} className="bb2-crawler-review-block">
      <small className={held ? 'bb2-crawler-held-label' : 'bb2-crawler-source-label'}>
        {held ? 'Held / excluded' : block.source === 'structured_data' ? 'From website structured data' : 'Visible website content'}
      </small>
      {block.text && <p>{block.text}</p>}
      {Array.isArray(block.rows) && block.rows.length > 0 && <div className="bb-platform-table-scroll"><table><tbody>{block.rows.map((row,i)=><tr key={i}>{(Array.isArray(row) ? row : Object.values(row || {})).map((cell,j)=><td key={j}>{typeof cell === 'object' ? '—' : String(cell ?? '')}</td>)}</tr>)}</tbody></table></div>}
    </div>)}
  </div>;
}

function usePlatformConfirm() {
  const pending = useRef(null);
  const [message, setMessage] = useState('');
  const finish = useCallback((accepted) => {
    const resolve = pending.current;
    pending.current = null;
    setMessage('');
    resolve?.(accepted);
  }, []);
  useEffect(() => () => { pending.current?.(false); pending.current = null; }, []);
  const confirm = useCallback((text) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      pending.current = resolve;
      setMessage(text);
    });
  }, []);
  const dialog = message ? <Modal title="Confirm action" description={message}
    onClose={() => finish(false)} footer={<>
      <button type="button" className="bb2-soft-button" onClick={() => finish(false)}>Cancel</button>
      <button type="button" className="bb2-main-button" onClick={() => finish(true)}>Confirm</button>
    </>}/> : null;
  return { confirm, dialog };
}

function BrainKnowledgeExplorer({ readOnly, notify, reviewDocument = null, onKnowledgeChanged }) {
  const { confirm, dialog } = usePlatformConfirm();
  const [sourceType, setSourceType] =
    useState('');

  const [status, setStatus] =
    useState('');

  const [searchText, setSearchText] =
    useState('');

  const [page, setPage] =
    useState(1);

  const [listResult, setListResult] =
    useState(null);

  const [processingError, setProcessingError] =
    useState('');
  const [failedPage, setFailedPage] = useState(1);

  const pageSize = 20;

  const searchLimit = 50;

  const queryText =
    searchText.trim();

  const isSearching =
    Boolean(queryText);
  const [selected, setSelected] = useState(null);
  const [review, setReview] = useState(null);
  const [correction, setCorrection] = useState('');
  const [confirmedReview, setConfirmedReview] = useState(false);
  const [processing, setProcessing] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);

  // Open the exact knowledge item backing the selected document, rather than
  // leaving the owner to guess which source to review.
  useEffect(() => {
    if (!reviewDocument) return undefined;
    let active = true;
    setSourceType(reviewDocument.source_type || 'document');
    setStatus('');
    setSearchText('');
    setPage(1);
    setSelected(null);
    setReview(null);
    setCorrection('');
    setConfirmedReview(false);
    if (!reviewDocument.knowledge_item_id) {
      setError('This document has not received a knowledge item ID yet. Refresh the document list after processing starts.');
      return undefined;
    }
    const open = async () => {
      setBusy('detail');
      try {
        const item = await knowledgeApi.item(reviewDocument.knowledge_item_id);
        const reviewData = await knowledgeApi.fullReview(reviewDocument.knowledge_item_id);
        if (item.source_version !== reviewData.source_version) throw new Error('Source changed. Reload the review.');
        if (!active) return;
        setSelected(item);
        setReview(reviewData);
        setCorrection(reviewData?.correction?.content || '');
        setError('');
      } catch (error) { if (active) setError(getError(error)); }
      finally { if (active) setBusy(''); }
    };
    open();
    return () => { active = false; };
  }, [reviewDocument]);

  const listKey = JSON.stringify([
    sourceType,
    status,
    queryText,
    page,
    refreshVersion,
  ]);

  const currentList =
    listResult?.key === listKey
      ? listResult
      : null;

  const displayed =
    currentList?.rows || [];

  const listLoading =
    !currentList;

  const listError =
    currentList?.error || '';

  const listTotal =
    currentList?.total;

  useEffect(() => {
    const controller =
      new AbortController();

    let active = true;
    let timer;

    let needsPolling = false;

    const pendingStates = [
      'pending',
      'extracting',
      'chunking',
      'indexing',
    ];

    const load = async () => {
      const [result, health] =
        await Promise.allSettled([

          Promise.resolve().then(() =>
            isSearching

              ? knowledgeApi.search(
                  queryText,
                  searchLimit,
                  {
                    source_type: sourceType,
                    status,
                    signal: controller.signal,
                  }
                )

              : knowledgeApi.items({
                  source_type: sourceType,
                  status,
                  page,
                  page_size: pageSize,
                  signal: controller.signal,
                })
          ),

          knowledgeApi.processing({
            failed_page: failedPage,
            failed_page_size: 20,
            signal: controller.signal,
          }),

        ]);

      if (
        !active ||
        controller.signal.aborted
      ) {
        return;
      }

      let rows = [];
      let listFailed = false;

      try {
        if (
          result.status === 'rejected'
        ) {
          throw result.reason;
        }

        const data = result.value;

        rows = isSearching
          ? data?.results
          : data?.items;

        if (!Array.isArray(rows)) {
          throw new Error(
            'Invalid knowledge response.'
          );
        }

        const total = isSearching
          ? null
          : data.total;

        if (
          !isSearching &&
          (
            !Number.isInteger(total) ||
            total < 0
          )
        ) {
          throw new Error(
            'Invalid knowledge pagination response.'
          );
        }

        const lastPage =
          Math.max(
            1,
            Math.ceil(total / pageSize)
          );

        if (
          !isSearching &&
          page > lastPage
        ) {
          setPage(lastPage);
        } else {
          setListResult({
            key: listKey,
            rows,
            total,
            error: '',
          });
        }

      } catch (failure) {
        listFailed = true;

        setListResult({
          key: listKey,
          rows: [],
          total: null,
          error: getError(failure),
        });
      }

      /* Processing provider status */

      if (
        health.status === 'fulfilled' &&
        health.value
      ) {
        setProcessing(health.value);
        if (Number.isInteger(health.value?.failed?.total)) {
          const last = Math.max(1, Math.ceil(health.value.failed.total / 20));
          if (failedPage > last) setFailedPage(last);
        }

        setProcessingError('');
      } else {
        setProcessing(null);

        setProcessingError(
          health.status === 'rejected'

            ? getError(health.reason)

            : 'Processing status was not returned.'
        );
      }

      const counts =
        health.status === 'fulfilled'
          ? health.value?.counts
          : null;

      needsPolling =

        (
          !listFailed &&
          rows.some(item =>
            isDocumentProcessing(item)
          )
        )

        ||

        pendingStates.some(state =>
          Number(counts?.[state]) > 0
        )

        ||

        (
          needsPolling &&
          (
            listFailed ||
            health.status === 'rejected'
          )
        );

      /* Poll only while processing is active.
         Avoid overlapping requests. */

      if (needsPolling && active) {
        timer = setTimeout(
          load,
          5000
        );
      }
    };

    /* Debounce knowledge search */

    timer = setTimeout(
      load,
      isSearching ? 300 : 0
    );

    return () => {
      active = false;

      clearTimeout(timer);

      controller.abort();
    };

  }, [
    sourceType,
    status,
    queryText,
    isSearching,
    page,
    listKey,
    pageSize,
    searchLimit,
    failedPage,
  ]);

  const chooseItem = async (item) => {
    setBusy('detail'); setSelected(null); setReview(null); setConfirmedReview(false); setCorrection('');
    try {
      const detail = await knowledgeApi.item(item.id || item.item_id);
      setSelected(detail);
      if (['document','website'].includes(detail.source_type)) {
        const response = await knowledgeApi.fullReview(detail.id || detail.item_id);
        if (detail.source_version !== response.source_version) throw new Error('Source changed. Reload the review.');
        setReview(response);
        setCorrection(response?.correction?.content || '');
      }
    } catch (failure) { setSelected(null); setReview(null); notify(getError(failure),'error'); }
    finally { setBusy(''); }
  };

  const loadChunkPage = async (page) => {
    if (!selected || busy) return;
    setBusy('chunks');
    try {
      const detail = await knowledgeApi.item(selected.id, { chunk_page: page, chunk_page_size: 20 });
      if (detail.id !== selected.id || detail.source_version !== selected.source_version) {
        setSelected(null); setReview(null); setConfirmedReview(false);
        throw new Error('Source changed. Open it again.');
      }
      setSelected(detail);
    } catch (failure) { notify(getError(failure), 'error'); }
    finally { setBusy(''); }
  };

  const mutate = async (operation) => {
    if (!selected || readOnly || busy) return;
    const itemId = selected.id || selected.item_id;
    const version = selected.source_version;
    if (!Number.isInteger(version)) { notify('Source version is missing; refresh item before saving.', 'error'); return; }
    const done = async (action) => {
      await action();
      notify('Knowledge updated. Refreshing current version…');
      setSelected(null); setReview(null); setConfirmedReview(false);
      setRefreshVersion((v) => v + 1);
      onKnowledgeChanged?.();
    };
    setBusy(operation);
    try {
      if (operation === 'correct') {
        if (!correction.trim() || correction.length > 500000) throw new Error('Replacement knowledge must be 1–500,000 characters.');
        if (!await confirm('Replace ALL extracted information for this source with your corrected text?')) return;
        await done(() => knowledgeApi.correction(itemId,version,correction));
      } else if (operation === 'accept') {
        if (selected.source_type !== 'document' || review?.source_version !== version || !review?.review_complete || review.pages?.total !== review.pages?.items?.length || !review.can_accept || !review.extraction_hash || review.pages.total === 0 || !confirmedReview) throw new Error('Review every page against the original and tick the acknowledgement first.');
        await done(() => knowledgeApi.accept(itemId,{expected_version:version,extraction_hash:review.extraction_hash,acknowledged:true}));
      } else if (operation === 'remove-correction') {
        if (!await confirm('Remove your correction and restore the original extraction?')) return;
        await done(() => knowledgeApi.removeCorrection(itemId,version));
      } else if (operation === 'reindex') {
        await done(() => knowledgeApi.reindex(itemId,{expected_version:version,re_extract:false,remove_correction:false}));
      } else if (operation === 'reextract') {
        const removal = Boolean(review?.correction);
        if (!await confirm(removal
          ? 'Re-extract source and REMOVE the existing owner correction? This cannot be undone.'
          : 'Re-extract the original source? This will reprocess the file/website.')) return;
        await done(() => knowledgeApi.reindex(itemId,{expected_version:version,re_extract:true,remove_correction:removal}));
      } else if (operation === 'reject') {
        if (!await confirm('Stop the AI from using this knowledge version?')) return;
        await done(() => knowledgeApi.reject(itemId,version));
      } else if (operation === 'approve') {
        await done(() => knowledgeApi.approve(itemId,version));
      }
    } catch (failure) {
      if (['KNOWLEDGE_409_VERSION', 'KNOWLEDGE_409_STALE_REVIEW'].includes(failure.code)) {
        setSelected(null); setReview(null); setConfirmedReview(false);
        setRefreshVersion(value => value + 1);
      }
      notify(failure.code === 'KNOWLEDGE_409_VERSION' || failure.code === 'KNOWLEDGE_409_STALE_REVIEW'
        ? 'The source changed. Open it again before retrying.' : getError(failure),'error');
    } finally { setBusy(''); }
  };

  return (
    <div className="bb2-knowledge-explorer" id="bb2-brain-knowledge-explorer">
      {reviewDocument && <p className="bb2-brain-review-hint" role="status">
        Review knowledge source: <strong>{reviewDocument.title || 'Selected source'}</strong>. Inspect its extracted content and correct or approve the current version if needed.
      </p>}
      <div className="bb2-brain-explorer-controls">
        <label className="bb2-search"><Icon name="Search" size={16}/>
          <input aria-label="Search indexed knowledge" placeholder="Search titles and content…" value={searchText} maxLength={2000} onChange={(e) => { setSearchText(e.target.value); setPage(1); }}/> 
        </label>
        <select className="bb2-control" aria-label="Knowledge type" value={sourceType} onChange={(e) => { setSourceType(e.target.value); setPage(1); }}>
          <option value="">All types</option>{['faq','promotion','document','website','chat_training'].map((value) => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}
        </select>
        <select className="bb2-control" aria-label="Processing status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>{['pending','extracting','chunking','indexing','ready','needs_review','failed'].map((value) => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}
        </select>
        <button
          type="button"
          className="bb2-soft-button"
          onClick={() =>
            setRefreshVersion(v => v + 1)
          }
        >
          Refresh
        </button>

        {(searchText || sourceType || status) && (
          <button
            type="button"
            className="bb2-soft-button"
            onClick={() => {
              setSearchText('');
              setSourceType('');
              setStatus('');
              setPage(1);
            }}
          >
            Reset filters
          </button>
        )}
      </div>
      {error && <p className="bb2-error" role="alert">{error}</p>}
      {listError && (
        <p className="bb2-error" role="alert">
          {listError}
        </p>
      )}

      {processingError && (
        <p
          className="bb2-phase1-notice"
          role="status"
        >
          Processing status: {processingError}
        </p>
      )}

      {processing?.provider?.configured === false && (
        <p className="bb2-phase1-notice">
          AI processing provider is not configured on the backend.
          New sources may stay pending.
        </p>
      )}

      {processing?.provider?.configured !== false &&
       processing?.provider?.available === false && (
        <p className="bb2-phase1-notice">
          AI processing is temporarily unavailable
          {processing.provider.unavailable_reason
            ? ': ' + String(
                processing.provider.unavailable_reason
              ).replaceAll('_', ' ')
            : '.'}
        </p>
      )}

      {processing?.counts && (
        <p className="bb2-muted">
          Ready: {processing.counts.ready ?? '—'}
          {' · '}
          Pending: {processing.counts.pending ?? '—'}
          {' · '}
          Needs review: {processing.counts.needs_review ?? '—'}
          {' · '}
          Failed: {processing.counts.failed ?? '—'}
        </p>
      )}

      {processing?.failed?.total > 0 && <details className="bb2-brain-advanced-card">
        <summary>Failed knowledge sources ({processing.failed.total})</summary>
        {(processing.failed.items || []).map(item => <div className="bb2-saved-row" key={item.item_id}>
          <span>{item.title} · {item.retry_scheduled ? 'Retry scheduled' : 'Review required'}</span>
          <button type="button" className="bb2-soft-button" disabled={!!busy} onClick={() => chooseItem(item)}>Open</button>
        </div>)}
        <DashboardPagination page={processing.failed.page} pageSize={processing.failed.page_size}
          total={processing.failed.total} onChange={setFailedPage} disabled={!!busy}/>
      </details>}

      {listLoading && (
        <p className="bb2-muted" role="status">
          {isSearching
            ? 'Searching knowledge…'
            : 'Loading knowledge sources…'}
        </p>
      )}

      {!listLoading &&
        !listError &&
        isSearching && (
          <p className="bb2-muted">
            {displayed.length} ranked matches
            (up to {searchLimit}).
            Clear search to browse all sources.
          </p>
        )}
      <div className="bb2-brain-explorer-list">
        {displayed.map((item,index) => {
          const key = item.id || item.item_id || index;
          return <button key={key} type="button" className="bb2-brain-explorer-item" disabled={!!busy} onClick={() => chooseItem(item)}>
            <span>
              <strong>
                {item.title ||
                  item.source_type ||
                  'Knowledge source'}
              </strong>

              <small>
                {[
                  item.source_type?.replaceAll('_', ' '),
                  knowledgeStatusText(item),
                  item.approval_status,
                ].filter(Boolean).join(' · ')}
              </small>

              {isSearching && item.snippet && (
                <small>{String(item.snippet).slice(0,240)}{String(item.snippet).length > 240 ? '…' : ''}</small>
              )}
            </span>

            {item.ai_ready === true

              ? <b className="bb2-ready">
                  AI ready
                </b>

              : item.ai_ready === false

                ? <b className="bb2-not-ready">
                    Not AI ready
                  </b>

                : <small>
                    Readiness unavailable
                  </small>}
          </button>;
        })}
        {!displayed.length &&
          !listLoading &&
          !listError && (
            <p className="bb2-muted">
              No matching knowledge sources.
            </p>
          )}
      </div>

      {!isSearching &&
        !listLoading &&
        !listError &&
        Number.isInteger(listTotal) && (
          <DashboardPagination
            page={page}
            total={listTotal}
            pageSize={pageSize}
            onChange={setPage}
            disabled={!!busy}
          />
        )}
      {dialog}
      {selected && <section className="bb2-brain-advanced-card" aria-label="Knowledge source detail">
        <div className="bb2-brain-advanced-actions"><h3>{selected.title || 'Knowledge details'}</h3><button type="button" className="bb2-soft-button" disabled={!!busy} onClick={() => {setSelected(null);setReview(null);setConfirmedReview(false);}}>Close</button></div>
        <p className="bb2-muted">Version {selected.source_version ?? '—'} · {knowledgeStatusText(selected)} · Approval: {selected.approval_status || 'Unknown'}</p>
        {selected.source_type === 'website' && <WebsiteCoverageDetails coverage={selected.coverage}/>}
        
        {selected.chunks?.total > 0 && <details open>
          <summary>Indexed sections ({selected.chunks.total})</summary>
          {selected.chunks.items.map((section,i) => <div key={section.chunk_index ?? i} className="bb2-brain-advanced-card">
            {section.section_heading && <strong>{section.section_heading}</strong>}
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{section.content}</p>
            {section.source_url && <SafeSource url={section.source_url}>Open source</SafeSource>}
          </div>)}
          <DashboardPagination page={selected.chunks.page} pageSize={selected.chunks.page_size}
            total={selected.chunks.total} onChange={loadChunkPage} disabled={!!busy}/>
        </details>}
        {review && <div className="bb2-brain-review">
          <h3>Review extracted text ({review.pages?.items?.length ?? 0} of {review.pages?.total ?? 0} pages loaded)</h3>
          <p className="bb2-muted">Compare the original with the extracted content. An owner correction replaces the ENTIRE knowledge source, not just one line. Website sources cannot use document-only acceptance.</p>
          {review.source_type === 'document' && review.source_id && <button type="button" className="bb2-soft-button" onClick={() =>
            openPrivateDocument(
              () => knowledgeApi.downloadDocument(review.source_id),
              (failure) => notify(getError(failure), 'error')
            )
          }>Open original document</button>}
          {(review.pages?.items || []).map((page,i) => <details key={page.page || i} open={Boolean(page.uncertain)}>
            <summary>Page {page.page || i+1}: {page.title ? `${page.title} — ` : ''}{page.reason || (page.flags?.includes('conflict') ? 'Conflicting information' : page.uncertain ? 'Needs review' : 'Extracted')}</summary>
            {page.source_url && <SafeSource url={page.source_url}>Open source page</SafeSource>}
            {page.flags?.includes('conflict') && <p className="bb2-crawler-alert">This page contains conflicting values. Held lines below are NOT used by the AI.</p>}
            <ReviewPageBlocks blocks={page.blocks}/>
            <ReviewPageBlocks blocks={page.untrusted_blocks} held/>
          </details>)}
          {!readOnly && <>
            <label className="bb2-field">Corrected replacement text (entire source)
              <textarea className="bb2-control" rows={6} maxLength={500000} value={correction} onChange={(e) => setCorrection(e.target.value)} placeholder="Replace all extracted text with verified content…" />
            </label>
            {review.source_type === 'document' && review.can_accept && <label className="bb2-checkbox">
              <input type="checkbox" checked={confirmedReview} disabled={!!busy || !review.review_complete || review.pages.total !== review.pages.items.length || review.pages.total === 0} onChange={(e) => setConfirmedReview(e.target.checked)}/>
              I opened the original document and checked every meaningful page against the complete extraction above.
            </label>}
            {review.source_type === 'document' && !review.can_accept && <small className="bb2-muted">This extraction cannot be accepted. Use correction or re-extraction if appropriate.</small>}
          </>}
        </div>}
        {!readOnly && <div className="bb2-brain-advanced-actions">
          {review && <button type="button" className="bb2-main-button" disabled={!!busy || !correction.trim()} onClick={() => mutate('correct')}>Save correction</button>}
          {selected.source_type === 'document' && review?.can_accept && review.review_complete && <button type="button" className="bb2-soft-button" disabled={!!busy || !confirmedReview || review.pages.total !== review.pages.items.length || review.source_version !== selected.source_version} onClick={() => mutate('accept')}>Accept verified extraction</button>}
          {review?.correction && <button type="button" className="bb2-soft-button" disabled={!!busy} onClick={() => mutate('remove-correction')}>Remove correction</button>}
          <button type="button" className="bb2-soft-button" disabled={!!busy} onClick={() => mutate('reindex')}>Re-index</button>
          {review && <button type="button" className="bb2-soft-button" disabled={!!busy} onClick={() => mutate('reextract')}>Re-extract original</button>}
          {selected.approval_status !== 'rejected' && <button type="button" className="bb2-soft-button" disabled={!!busy} onClick={() => mutate('reject')}>Reject version</button>}
          {selected.approval_status !== 'approved' && <button type="button" className="bb2-main-button" disabled={!!busy} onClick={() => mutate('approve')}>Approve version</button>}
        </div>}
      </section>}
    </div>
  );
}


function usePlatformNotice() {
  const toast = useAdminToast();
  const showNotice = useCallback((message, type) => {
    const text = String(message?.message || message || '').trim();
    if (!text) return;
    const kind = ['success', 'error', 'warning', 'info'].includes(type) ? type :
      /saved|updated|deleted|created|uploaded|removed|success/i.test(text) ? 'success' : 'info';
    toast[kind](text);
  }, [toast]);
  return { showNotice, Notice: null };
}

const workspaceFields = [['name','Workspace name'], ['country','Country code']];
const profileFields = [
  ['business_name','Business name'], ['business_type','Business type',['product','service','hybrid']],
  ['address_line_1','Address line 1'], ['address_line_2','Address line 2'],
  ['city','City'], ['state','State / province'], ['postal_code','Postal code'], ['country','Country code'],
  ['timezone','Timezone'], ['storefront_currency','Storefront currency']
];

function PlatformRecordForm({ title, fields, api, notify }) {
  const [record,setRecord] = useState(null);
  const [values,setValues] = useState({});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [fieldErrors,setFieldErrors] = useState({});
  const [reload,setReload] = useState(0);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    setRecord(null); setError(''); setFieldErrors({});
    api.get().then(data => {
      if (!active) return;
      if (!data || typeof data !== 'object') throw new Error('No platform details returned.');
      setRecord(data); setValues(Object.fromEntries(fields.map(([key]) => [key,data[key] ?? ''])));
    }).catch(e => { if (active) setError(getError(e)); });
    return () => { active=false; };
  }, [api,fields,reload]);
  const save = async event => {
    event.preventDefault();
    if (lock.current || !record) return;
    const body = Object.fromEntries(fields.filter(([key]) => String(values[key] ?? '') !== String(record[key] ?? '')).map(([key]) => [key,String(values[key] ?? '').trim()]));
    if (!Object.keys(body).length) return;
    lock.current=true; setBusy(true); setError(''); setFieldErrors({});
    try {
      await api.update(body);
      notify(title + ' saved.', 'success');
      setReload(n=>n+1);
    } catch(e) {
      setError(getError(e));
      setFieldErrors(Object.fromEntries((Array.isArray(e.errors)?e.errors:[]).map(x=>[String(x.field||'').split('.').pop(),x.message])));
      notify('Unable to save '+title.toLowerCase()+'.','error');
    } finally {lock.current=false;setBusy(false);}
  };
  return <section className="bb2-section">
    <h2>{title}</h2>
    {error && <p role="alert" className="bb2-error">{error}</p>}
    {!record ? <><p role="status">{error ? 'Details unavailable.' : 'Loading platform details…'}</p>{error && <button type="button" className="bb2-soft-button" onClick={()=>setReload(n=>n+1)}>Retry</button>}</> :
      <form className="bb2-form-grid" onSubmit={save}>
        {fields.map(([key,label,options])=><Field key={key} title={label}>
          {options ? <select className="bb2-control" value={values[key]} disabled={busy} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}><option value="">Select…</option>{options.map(x=><option key={x} value={x}>{x}</option>)}</select> :
            <input className="bb2-control" value={values[key]} disabled={busy} maxLength={({address_line_1:255,address_line_2:255,city:120,state:120,postal_code:32})[key]} required={['name','business_name','country'].includes(key)} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}/>}
          {fieldErrors[key] && <small className="bb2-error" role="alert">{fieldErrors[key]}</small>}
        </Field>)}
        {record.billing_currency && <Field title="Billing currency (read-only)"><input className="bb2-control" value={record.billing_currency} readOnly/></Field>}
        <div className="bb2-wide"><button type="submit" className="bb2-main-button" disabled={busy || !fields.some(([key])=>String(values[key]??'')!==String(record[key]??''))}>{busy?'Saving…':'Save changes'}</button></div>
      </form>}
  </section>;
}
function PlatformProfile({ notify }) {
  return <div className="bb2-brain-page-content"><PlatformRecordForm title="Platform workspace" fields={workspaceFields} api={platformApi.workspace} notify={notify}/><PlatformRecordForm title="Platform business profile" fields={profileFields} api={platformApi.profile} notify={notify}/></div>;
}

export default function AdminPlatformBrainPage() {
  const { confirm, dialog } = usePlatformConfirm();
  const { showNotice, Notice } = usePlatformNotice();
  const readOnly = false;

  const [searchParams, setSearchParams] =
    useSearchParams();

  const requestedTab = searchParams.get('tab');

  const tab = brainTabs.some(
    ([, value]) => value === requestedTab
  )
    ? requestedTab
    : 'what-ai-knows';


  const [overview, setOverview] = useState(null);
  const [overviewSource, setOverviewSource] = useState('knowledge');
  const [behaviourVersion, setBehaviourVersion] =
    useState(null);

  const [behaviourReload, setBehaviourReload] =
    useState(0);
  const [behaviourAvailable, setBehaviourAvailable] = useState(false);
  const [testSessions, setTestSessions] = useState([]);

  const [testChannel, setTestChannel] =
    useState('webchat');

  const [testSessionPage, setTestSessionPage] =
    useState(1);

  const [testSessionsTotal, setTestSessionsTotal] =
    useState(null);

  const [testSessionsLoading, setTestSessionsLoading] =
    useState(false);

  const [testSessionsError, setTestSessionsError] =
    useState('');

  const [testSessionsReload, setTestSessionsReload] =
    useState(0);

  const [testOperation, setTestOperation] =
    useState('');

  const testActionLock =
    useRef(false);

  const refreshTestSessions = () => {
    setTestSessionPage(1);

    setTestSessionsReload(
      value => value + 1
    );
  };
  const [testSessionId, setTestSessionId] = useState('');
  const [testSessionStatus, setTestSessionStatus] = useState('active');
  const [testSessionMine, setTestSessionMine] = useState(true);
  const [testExplanations, setTestExplanations] = useState({});
  const [testProgress, setTestProgress] = useState('');
  const testPending = useRef(null);
  const [overviewLoading, setOverviewLoading] =
    useState(true);
  const [overviewError, setOverviewError] =
    useState('');

  const [setup, setSetup] = useState(initialSetup);
  const [hours, setHours] = useState(() =>
    normaliseHours([])
  );
  const [rules, setRules] = useState(initialRules);

  const [closedDates, setClosedDates] = useState([]);
  const [staff, setStaff] = useState([]);
  const [locations, setLocations] = useState([]);
  const [hoursLocation, setHoursLocation] = useState('');
  const [websiteDetails, setWebsiteDetails] = useState(null);
  const [websiteRefreshVersion, setWebsiteRefreshVersion] = useState(0);
  const [editingStaffId, setEditingStaffId] = useState(null);
  const [editingLocationId, setEditingLocationId] = useState(null);
  const [editingKnowledgeId, setEditingKnowledgeId] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [entries, setEntries] = useState([]);

  const [errors, setErrors] = useState({});
  const [formFieldErrors, setFormFieldErrors] = useState({});
  const storeFieldErrors = (scope, error) => setFormFieldErrors(old => ({...old,[scope]:Object.fromEntries((Array.isArray(error?.errors)?error.errors:[]).filter(item=>item.field&&item.message).map(item=>[String(item.field).split('.').pop(),item.message]))}));
  const fieldError = (scope, key) => formFieldErrors[scope]?.[key] ? <small className="bb2-error" role="alert">{formFieldErrors[scope][key]}</small> : null;
  const [loadedResources,setLoadedResources] = useState({});
  const [saving, setSaving] = useState('');

  const [modal, setModal] = useState('');
  const [staffForm, setStaffForm] = useState(initialStaff);

  const [locationForm, setLocationForm] = useState(initialLocation);
  const [locationCustomHours, setLocationCustomHours] = useState(() => normaliseHours([]));


  const [dateForm, setDateForm] = useState({
    date: '', day_type: 'Closed all day', reason: '',
    open_time: '09:00', close_time: '17:00',
  });

  const [knowledgeSection, setKnowledgeSection] =
    useState('FAQs');

  const [notApplicable, setNotApplicable] =
    useState({});

  const [editor, setEditor] = useState(initialEditor);
  const [documentFile, setDocumentFile] = useState(null);
  const documentInputRef = useRef(null);
  const documentsProcessingRef = useRef(false);
  const documentRowsRef = useRef([]);
  const documentsFollowupPollsRef = useRef(0);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [reviewDocumentTarget, setReviewDocumentTarget] = useState(null);
  const [documentEditingId, setDocumentEditingId] = useState(null);
  const [documentEditForm, setDocumentEditForm] = useState({ title: '', description: '', allow_whatsapp_share: false });

  const [lookup, setLookup] = useState({
    question: '',
    result: '',
  });

  const [testText, setTestText] = useState('');
  const [testMessages, setTestMessages] = useState([]);
  const [testSending, setTestSending] = useState(false);

  const applyDocuments = useCallback((response) => {
    const rows = records(response, 'documents');
    documentsProcessingRef.current = rows.some(isDocumentProcessing);
    documentRowsRef.current = rows;
    setDocuments(rows);
    return rows;
  }, []);

  const fetchDocuments = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setDocumentsLoading(true);
    try {
      const response = await knowledgeApi.list('Documents');
      applyDocuments(response);
      setErrors((old) => ({ ...old, documents: '' }));
      return response;
    } catch (error) {
      setErrors((old) => ({ ...old, documents: getError(error) }));
      throw error;
    } finally {
      if (!silent) setDocumentsLoading(false);
    }
  }, [applyDocuments]);

  // Knowledge documents are processed asynchronously. Poll only while the
  // documents tab is visible AND a document is still processing. A status such
  // as needs_review is terminal until the owner acts, so don't poll forever.
  useEffect(() => {
    if (tab !== 'knowledge' || knowledgeSection !== 'Documents' || notApplicable.Documents) {
      return undefined;
    }
    let active = true;
    let inFlight = false;
    const load = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const pending = documentRowsRef.current.filter(isDocumentProcessing);
        if (pending.length) {
          // New Phase 7 endpoint: poll only pending document IDs, not the entire list.
          const changes = await Promise.all(pending.map((row) =>
            knowledgeApi.getDocument(row.id || row.document_id)
          ));
          if (!active) return;
          const indexed = new Map(changes.map((row) => [row.id || row.document_id, row]));
          const nextRows = documentRowsRef.current.map((row) => indexed.get(row.id || row.document_id) || row);
          documentRowsRef.current = nextRows;
          documentsProcessingRef.current = nextRows.some(isDocumentProcessing);
          setDocuments(nextRows);
          setErrors((old) => ({ ...old, documents: '' }));
        } else {
          await fetchDocuments({ silent: true });
        }
      } catch {
        // If the new detail route is not deployed yet, the existing list
        // endpoint is still a safe fallback. Keep the visible error if both fail.
        try { await fetchDocuments({ silent: true }); }
        catch { /* Existing list error is displayed in the library. */ }
      } finally { inFlight = false; }
    };
    load();
    const interval = setInterval(() => {
      // A newly uploaded record may take a few moments to appear in a list.
      // Keep a short follow-up window even if the immediate GET is empty.
      const followup = documentsFollowupPollsRef.current > 0;
      if (followup) documentsFollowupPollsRef.current -= 1;
      if (documentsProcessingRef.current || followup) load();
    }, 5000);
    return () => { active = false; clearInterval(interval); };
  }, [tab, knowledgeSection, notApplicable.Documents, fetchDocuments]);

  useEffect(() => {
    if (tab !== 'test-ai') return undefined;

    const controller =
      new AbortController();

    setTestSessionsLoading(true);
    setTestSessionsError('');

    testAiApi.sessions({
      page: testSessionPage,
      page_size: 20,
      signal: controller.signal,
    })

      .then(data => {
        if (controller.signal.aborted) return;

        if (
          !Array.isArray(data?.items) ||
          !Number.isInteger(data.total) ||
          data.total < 0
        ) {
          throw new Error(
            'Invalid test session list.'
          );
        }

        setTestSessions(data.items);

        setTestSessionsTotal(data.total);

        const last = Math.max(
          1,
          Math.ceil(data.total / 20)
        );

        if (testSessionPage > last) {
          setTestSessionPage(last);
        }
      })

      .catch(error => {
        if (controller.signal.aborted) return;

        setTestSessions([]);

        setTestSessionsTotal(null);

        setTestSessionsError(
          getError(error)
        );
      })

      .finally(() => {
        if (!controller.signal.aborted) {
          setTestSessionsLoading(false);
        }
      });

    return () => controller.abort();

  }, [
    tab,
    testSessionPage,
    testSessionsReload,
  ]);

  /* START A NEW TEST */

  const newTest = () => {
    if (
      testActionLock.current ||
      testSending
    ) return;

    testPending.current = null;

    setTestSessionId('');

    setTestChannel('webchat');

    setTestSessionStatus('active');

    setTestSessionMine(true);

    setTestMessages([]);

    setTestText('');

    setTestExplanations({});
  };

  /* RESUME SAVED SESSION */

  const resumeTestSession = async (
    sessionId
  ) => {
    if (
      testActionLock.current ||
      testSending
    ) return;

    testActionLock.current = true;

    setTestOperation('history');

    try {
      const response =
        await testAiApi.fullSession(
          sessionId
        );

      if (
        testPending.current?.sessionId !==
        sessionId
      ) {
        testPending.current = null;
      }

      setTestSessionId(sessionId);

      setTestChannel(
        response.channel || ''
      );

      setTestSessionStatus(
        response.status || 'unknown'
      );

      setTestSessionMine(
        response.is_mine === true
      );

      setTestMessages(
        response.messages.items.map(
          mapTestMessage
        )
      );

      setTestExplanations({});

      setTestText('');

    } catch (failure) {
      showNotice(
        getError(failure),
        'error'
      );

    } finally {
      testActionLock.current = false;

      setTestOperation('');
    }
  };


  const changeTab = (value, anchor) => {
    setSearchParams(
      value === 'what-ai-knows'
        ? {}
        : { tab: value },
      { replace: true }
    );

    if (anchor) {
      window.requestAnimationFrame(() => {
        document.getElementById(anchor)?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    }
  };

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError('');
    // An unavailable Knowledge overview should not hide the separate advanced
    // AI Brain overview (and vice versa). Keep document totals distinct from
    // the count of files that may be SENT to WhatsApp customers.
    const [knowledgeResult, advancedResult] = await Promise.allSettled([
      knowledgeApi.overview(),
      brainOverviewApi.request(),
    ]);
    const summary = knowledgeResult.status === 'fulfilled' ? knowledgeResult.value : null;
    const advanced = advancedResult.status === 'fulfilled' ? advancedResult.value : null;

    if (summary) {
      setNotApplicable({
        FAQs: summary?.faqs?.is_applicable === false,
        Promotions: summary?.promotions?.is_applicable === false,
        Documents: summary?.documents?.is_applicable === false,
        Website: summary?.website?.is_applicable === false,
        'Chat Training': summary?.chat_training?.is_applicable === false,
      });
    }
    const fallback = {
      faqs_count: summary?.faqs?.count ?? null,
      promotions_count: summary?.promotions?.count ?? null,
      documents_count: summary?.documents?.count ?? null,
      website_count: !summary?.website ? null : summary.website.status === 'not_connected' ? 0 : 1,
      website_connected: Boolean(summary?.website?.url) ||
        (Boolean(summary?.website?.status) && summary.website.status !== 'not_connected'),
      chat_training_count: summary?.chat_training?.count ?? null,
    };
    if (advanced) {
      setOverviewSource('advanced');
      setOverview({
        ...fallback, ...advanced,
        business_description: advanced?.always_knows?.business_profile?.summary ?? '',
        services_count: advanced?.always_knows?.services?.count ?? null,
        products_count: advanced?.always_knows?.products?.count ?? null,
        // NEVER replace total uploaded documents with shareable documents.
        documents_count: fallback.documents_count,
        shareable_documents_count: advanced?.always_knows?.documents_it_can_send?.count ?? null,
        hours_configured: advanced?.always_knows?.opening_hours?.status === 'configured',
        ai_behaviour_summary: advanced?.always_knows?.personality_and_instructions?.agent_name || '',
        ai_behaviour_configured: advanced?.always_knows?.personality_and_instructions?.status === 'configured',
      });
    } else {
      setOverviewSource('knowledge');
      setOverview(summary ? fallback : null);
    }
    const errors = [
      knowledgeResult.status === 'rejected' ? knowledgeResult.reason : null,
      advancedResult.status === 'rejected' && advancedResult.reason?.status !== 404
        ? advancedResult.reason : null,
    ].filter(Boolean);
    if (errors.length) setOverviewError(errors.map(getError).join(' · '));
    setOverviewLoading(false);
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (tab !== 'setup') return undefined;

    let active = true;

    setBehaviourAvailable(false);

    setBehaviourVersion(null);

    setErrors(prev => ({
      ...prev,
      behaviour: '',
      stock_display: '',
    }));

    brainConfigApi.get().then((value) => {
      if (!active) return;

      if (
        !Number.isInteger(value?.version) ||
        value.version < 0
      ) {
        throw new Error(
          'AI settings version was not returned.'
        );
      }

      setBehaviourAvailable(true);

      setBehaviourVersion(value.version);
      setSetup((current) => ({
        ...current,
        agent_name: value?.agent_name ?? '',
        agent_gender: ({not_set:'Not set',female:'Female',male:'Male',neutral:'Neutral'})[value?.gender] || 'Not set',
        reply_language: ({automatic:'Automatic',en:'English',ur:'Urdu','ur-Latn':'Roman Urdu',customer_language:'Customer language'})[value?.reply_language] || 'Automatic',
        tone: value?.tone ? value.tone[0].toUpperCase() + value.tone.slice(1) : 'Friendly',
        reply_length: value?.reply_length ? value.reply_length[0].toUpperCase() + value.reply_length.slice(1) : 'Medium',
        custom_instructions: value?.custom_instructions || '',
        goodbye_message:
          value?.goodbye_message || '',

        stock_display:

          ['approximate', 'exact'].includes(
            value?.stock_display
          )

            ? value.stock_display

            : '',

      }));
      setErrors((prev) => ({ ...prev, behaviour: '' }));
    }).catch((error) => {
      if (!active) return;
      setBehaviourAvailable(false);
      setErrors((prev) => ({...prev, behaviour: error.status === 404 ? 'AI Behaviour endpoint is not enabled on the backend yet.' : getError(error)}));
    });
    return () => { active = false; };
  }, [tab, behaviourReload]);

  const saveBehaviour = async (event) => {
    event.preventDefault();
    if (
      readOnly ||
      !behaviourAvailable ||
      saving ||
      !Number.isInteger(behaviourVersion)
    ) {
      return;
    }

    setErrors(prev => ({
      ...prev,
      behaviour: '',
      stock_display: '',
    }));
    const body = {
      agent_name: setup.agent_name.trim(),
      gender: ({'Not set':'not_set', Female:'female', Male:'male', Neutral:'neutral'})[setup.agent_gender] || 'not_set',
      reply_language: ({Automatic:'automatic', English:'en', Urdu:'ur', 'Roman Urdu':'ur-Latn', 'Customer language':'customer_language'})[setup.reply_language] || 'automatic',
      tone: setup.tone.toLowerCase(),
      reply_length: setup.reply_length.toLowerCase(),
      custom_instructions: setup.custom_instructions.trim(),
      goodbye_message:
        setup.goodbye_message.trim(),

      ...(
        ['approximate', 'exact'].includes(
          setup.stock_display
        )

          ? {
              stock_display:
                setup.stock_display,
            }

          : {}
      ),

    };
    if (!body.agent_name || body.agent_name.length > 60 || (body.custom_instructions?.length || 0) > 4000 || (body.goodbye_message?.length || 0) > 500) {
      showNotice('Check agent name (1–60), instructions (max 4,000), and goodbye message (max 500).', 'error');
      return;
    }
    storeFieldErrors('behaviour',null);
    setSaving('behaviour');
    try {
      const result =
        await brainConfigApi.update(
          body,
          behaviourVersion
        );

      let confirmed = result;

      if (
        !Number.isInteger(
          confirmed?.version
        ) ||

        confirmed.version < 0 ||

        (
          body.stock_display &&
          !['approximate', 'exact'].includes(
            confirmed?.stock_display
          )
        )
      ) {
        try {
          confirmed =
            await brainConfigApi.get();

        } catch (failure) {

          setBehaviourAvailable(false);

          setBehaviourVersion(null);

          setErrors(prev => ({
            ...prev,

            behaviour:
              'Save returned successfully, but the latest settings could not be reloaded. Reload settings before another edit.',
          }));

          showNotice(
            'Save returned successfully; current settings could not be verified.',
            'warning'
          );

          await loadOverview();

          return;
        }
      }

      if (
        !Number.isInteger(
          confirmed?.version
        ) ||
        confirmed.version < 0
      ) {
        setBehaviourAvailable(false);

        setBehaviourVersion(null);

        setErrors(prev => ({
          ...prev,

          behaviour:
            'Latest settings version is unavailable. Reload settings.',
        }));

        showNotice(
          'Settings version could not be verified.',
          'warning'
        );

        await loadOverview();

        return;
      }

      setBehaviourVersion(
        confirmed.version
      );

      const confirmedStock =
        ['approximate', 'exact'].includes(
          confirmed.stock_display
        )

          ? confirmed.stock_display

          : '';

      setSetup(current => ({
        ...current,

        stock_display:
          confirmedStock,
      }));

      if (
        body.stock_display &&
        confirmedStock !==
          body.stock_display
      ) {
        setErrors(prev => ({
          ...prev,

          stock_display:
            'The backend did not confirm the requested stock display value.',
        }));

        showNotice(
          'Review the returned stock setting before retrying.',
          'warning'
        );

      } else {
        showNotice(
          'AI behaviour saved.'
        );
      }

      await loadOverview();
    } catch (error) {
      storeFieldErrors('behaviour',error);
      if (
        error.code === 'AI_CONFIG_409_STALE'
      ) {
        const message =
          'Someone changed these settings. Reload and review the latest settings before saving again.';

        showNotice(
          message,
          'error'
        );

        setBehaviourAvailable(false);

        setBehaviourVersion(null);

        setErrors(prev => ({
          ...prev,
          behaviour: message,
        }));

      } else {

        const stockError =
          Array.isArray(error?.errors)

            ? error.errors.find(
                item =>
                  item?.field === 'stock_display'
              )?.message

            : '';

        setErrors(prev => ({
          ...prev,

          behaviour:
            getError(error),

          stock_display:
            stockError || '',
        }));

        showNotice(
          getError(error),
          'error'
        );
      }
    } finally { setSaving(''); }
  };


  // Load only the data required by the selected tab.
  useEffect(() => {
    let active = true;

    const setError = (key, message) => {
      if (!active) return;

      setErrors((current) => ({
        ...current,
        [key]: message,
      }));
    };

    async function loadResource(api, key, update, options = {}) {
      setLoadedResources(current=>({...current,[key]:false}));
      if (!isConfigured(api)) {
        setError(key, 'API is not configured.');
        return;
      }

      try {
        const response = await api.request(options);

        if (active) {
          update(response);
          setLoadedResources(current=>({...current,[key]:true}));
          setError(key, '');
        }
      } catch (error) {
        setError(key, getError(error));
      }
    }

    if (tab === 'setup') {
      setLoadedResources(current=>({...current,setup:false}));
      if (isConfigured(brainSetupApi)) {
        Promise.all([
          brainSetupApi.request(),
          getPlatformWorkspace().catch(() => null),
        ])
          .then(([response, workspace]) => {
            if (!active) return;

            const value =
              response?.profile ||
              response?.settings ||
              response ||
              {};

            // IMPORTANT: /setup and /ai-config load independently.
            // Merge ONLY business fields here; replacing the whole setup object
            // would reset the saved AI gender, language, tone and instructions.
            setSetup((current) => ({
              ...current,
              business_name: value.business_name ?? workspace?.name ?? '',
              industry: value.industry ?? '',
              business_description: value.business_description ?? '',
              whatsapp_number: value.business_phone ?? '',
              business_phone: value.business_phone ?? '',
              business_address: value.address ?? '',
              address: value.address ?? '',
              timezone: value.timezone ?? '',
            }));

            setLoadedResources(current=>({...current,setup:true}));
            setError('setup', '');
          })
          .catch((error) =>
            setError('setup', getError(error))
          );
      } else {
        setError(
          'setup',
          'AI setup API is not configured.'
        );
      }
    }

    if (tab === 'hours-staff') {
      loadResource(
        businessHoursApi, 'hours',
        (response) => setHours(normaliseHours(response)),
        hoursLocation ? { query: { location_id: hoursLocation } } : {}
      );
      loadResource(locationsApi, 'locations', (response) => setLocations(records(response, 'locations')));

      loadResource(
        bookingRulesApi,
        'rules',
        (response) => setRules(rulesFromApi(response?.rules || response))
      );

      loadResource(
        closedDatesApi, 'dates',
        (response) => setClosedDates(records(response, 'dates')),
        hoursLocation ? { query: { location_id: hoursLocation } } : {}
      );

      loadResource(
        staffApi,
        'staff',
        (response) =>
          setStaff(records(response, 'staff'))
      );
    }

    if (tab === 'locations') {
      loadResource(
        locationsApi,
        'locations',
        (response) =>
          setLocations(records(response, 'locations'))
      );
    }

    return () => {
      active = false;
    };
  }, [tab, hoursLocation]);

  // The Phase 1 backend has separate CRUD paths for every knowledge section.
  useEffect(() => {
    if (tab !== 'knowledge') return undefined;
    let active = true;
    setEditingKnowledgeId(null);
    setEditor(initialEditor);
    setEntries([]);
    setFormFieldErrors(old => ({...old,knowledge:{},document:{},'document-details':{}}));
    if (knowledgeSection === 'Website') {
      knowledgeApi.website().then((value) => {
        if (active) {
          setWebsiteDetails(value);
          setEditor((current) => ({ ...current, website_url: value?.url || '' }));
        }
      }).catch((error) => {
        if (active) setErrors((current) => ({ ...current, entries: getError(error) }));
      });
    } else if (knowledgeSection !== 'Documents') {
      knowledgeApi.list(knowledgeSection).then((response) => {
        if (active) {
          setEntries(records(response, 'entries'));
          setErrors((current) => ({ ...current, entries: '' }));
        }
      }).catch((error) => {
        if (active) setErrors((current) => ({ ...current, entries: getError(error) }));
      });
    }
    return () => { active = false; };
  }, [tab, knowledgeSection]);

  // Website crawl is asynchronous. Poll the existing GET website endpoint while
  // processing/retrying, and stop once the backend publishes a terminal state.
  // Snapshot only the response fields that matter for polling. Depending on the
  // entire websiteDetails object would restart the interval on every GET.
  const crawlerStatus = websiteDetails?.status;
  const crawlerStatusDetail = websiteDetails?.status_detail;
  const crawlerAiReady = websiteDetails?.ai_ready;
  const crawlerLastCrawledAt = websiteDetails?.last_crawled_at;
  const crawlerPagesCrawled = websiteDetails?.pages_crawled;
  const shouldPollWebsite = isWebsiteProcessing(websiteDetails);

  useEffect(() => {
    if (tab !== 'knowledge' || knowledgeSection !== 'Website' || !shouldPollWebsite || notApplicable.Website) return undefined;
    let alive = true;
    let inFlight = false;
    const timer = setInterval(async () => {
      if (!alive || inFlight) return;
      inFlight = true;
      try {
        const updated = await knowledgeApi.website();
        if (!alive) return;
        const changed = updated?.status !== crawlerStatus ||
          updated?.ai_ready !== crawlerAiReady ||
          updated?.last_crawled_at !== crawlerLastCrawledAt ||
          updated?.pages_crawled !== crawlerPagesCrawled ||
          updated?.status_detail !== crawlerStatusDetail;
        setWebsiteDetails(updated);
        if (changed) {
          setWebsiteRefreshVersion((current) => current + 1);
          loadOverview().catch(() => {});
          fetchDocuments({silent:true}).catch(() => {});
        }
      } catch (error) {
        if (alive) setErrors((current) => ({...current, entries: getError(error)}));
      } finally { inFlight = false; }
    }, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [tab, knowledgeSection, shouldPollWebsite, crawlerStatus, crawlerStatusDetail,
    crawlerAiReady, crawlerLastCrawledAt, crawlerPagesCrawled,
    notApplicable.Website, loadOverview, fetchDocuments]);

  const refreshKnowledgeList = async () => {
    if (knowledgeSection === 'Website') {
      const result = await knowledgeApi.website();
      setWebsiteDetails(result);
      setWebsiteRefreshVersion((current) => current + 1);
      setEditor((current) => ({ ...current, website_url: result?.url || '' }));
    } else if (knowledgeSection === 'Documents') {
      await fetchDocuments();
    } else {
      setEntries(records(await knowledgeApi.list(knowledgeSection), 'entries'));
    }
    await loadOverview();
  };

  const beginEditKnowledge = (item) => {
    setEditingKnowledgeId(item.id);
    setEditor((current) => ({
      ...current,
      question: item.question || '', answer: item.answer || '',
      title: item.title || '',
      content: item.details || item.training_notes || '',
      valid_until: item.valid_until || '',
      is_active: item.is_active ?? true,
    }));
    document.getElementById('bb2-knowledge-entry-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const removeKnowledgeItem = async (item) => {
    if (readOnly || !await confirm('Delete this entry?')) return;
    setSaving('delete-knowledge');
    try {
      await knowledgeApi.remove(knowledgeSection, item.id);
      await refreshKnowledgeList();
      showNotice('Entry deleted.');
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  // Save through existing backend resource APIs.
  const saveResource = async (
    key,
    api,
    method,
    body,
    onSuccess
  ) => {
    if (readOnly) { showNotice('Agent role has read-only access.'); return; }
    if (!isConfigured(api)) {
      showNotice('This API is not configured yet.');
      return;
    }

    if (saving || !loadedResources[key]) return;
    setErrors(old=>({...old,[key]:''}));
    storeFieldErrors(key,null);
    setSaving(key);

    try {
      const result = await api.request({
        method,
        body,
      });

      if (onSuccess) {
        await onSuccess(result);
      }

      showNotice('Changes saved.');
      await loadOverview();
    } catch (error) {
      setErrors(old=>({...old,[key]:getError(error)}));
      storeFieldErrors(key,error);
      showNotice(getError(error), 'error');
    } finally {
      setSaving('');
    }
  };

  const updateSetup = (key, value) =>
    setSetup((current) => ({
      ...current,
      [key]: value,
    }));

  const updateDay = (day, key, value) => {
    setHours((current) =>
      current.map((entry) =>
        entry.day === day
          ? { ...entry, [key]: value }
          : entry
      )
    );
  };

  const addBreak = (day) => {
    if (hours.find((row) => row.day === day)?.breaks?.length >= 5) {
      showNotice('Maximum five breaks are allowed per day.');
      return;
    }
    setHours((current) =>
      current.map((entry) =>
        entry.day === day
          ? {
              ...entry,
              breaks: [
                ...entry.breaks,
                { start_time: '', end_time: '' },
              ],
            }
          : entry
      )
    );
  };

  const updateBreak = (day, index, key, value) => {
    setHours((current) =>
      current.map((entry) =>
        entry.day === day
          ? {
              ...entry,
              breaks: entry.breaks.map((item, i) =>
                i === index
                  ? { ...item, [key]: value }
                  : item
              ),
            }
          : entry
      )
    );
  };

  const removeBreak = (day, index) => {
    setHours((current) =>
      current.map((entry) =>
        entry.day === day
          ? {
              ...entry,
              breaks: entry.breaks.filter(
                (_, i) => i !== index
              ),
            }
          : entry
      )
    );
  };

  const copyDay = (day) => {
    setHours((current) => {
      const source = current.find(
        (entry) => entry.day === day
      );

      if (!source) return current;

      return current.map((entry) =>
        entry.day === day
          ? entry
          : {
              ...entry,
              enabled: source.enabled,
              is_24_hours: source.is_24_hours,
              closes_next_day: source.closes_next_day,
              start_time: source.start_time,
              end_time: source.end_time,
              breaks: source.breaks.map(
                (item) => ({ ...item })
              ),
            }
      );
    });
  };

  const hoursReadOnly = readOnly || Boolean(hoursLocation && locations.find(
    (place) => place.id === hoursLocation
  )?.hours_type === 'same_as_business');

  const saveHours = async () => {
    if (hoursReadOnly || !loadedResources.hours || saving) return;
    try {
      const body = hoursAsPayload(hours);
      setSaving('hours');
      await businessHoursApi.request({
        method: 'PUT', body,
        query: hoursLocation ? { location_id: hoursLocation } : undefined,
      });
      showNotice('Working hours saved.');
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const saveSpecialDate = async (event) => {
    event.preventDefault();
    if (readOnly) return;
    const closed = dateForm.day_type === 'Closed all day';
    if (!dateForm.date || (!closed && (minuteOfDay(dateForm.open_time) === null || minuteOfDay(dateForm.close_time) === null || dateForm.open_time === dateForm.close_time))) {
      showNotice('Select a date and valid, different opening and closing times.', 'error'); return;
    }
    const zone = locations.find(item=>item.id===hoursLocation)?.effective_timezone || setup.timezone;
    if (zone) {
      try {
        const parts = new Intl.DateTimeFormat('en-CA', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
        const today = ['year','month','day'].map(type=>parts.find(part=>part.type===type)?.value).join('-');
        if (dateForm.date < today) { showNotice('Special dates cannot be in the past.', 'error'); return; }
      } catch { /* Backend validates against its authoritative timezone. */ }
    }
    const body = {
      date: dateForm.date, location_id: hoursLocation || null,
      is_closed_all_day: closed,
      open_time: closed ? null : dateForm.open_time,
      close_time: closed ? null : dateForm.close_time,
      note: dateForm.reason.trim() || null,
    };
    storeFieldErrors('date',null);
    setSaving('date');
    try {
      const created = await closedDatesApi.request({ method: 'POST', body });
      setClosedDates((current) => [...current, created]);
      setDateForm({ date: '', day_type: 'Closed all day', reason: '', open_time: '09:00', close_time: '17:00' });
      showNotice('Special date saved.');
    } catch (error) { storeFieldErrors('date',error); showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const saveNotApplicable = async () => {
    if (readOnly) return;
    const isApplicable = Boolean(notApplicable[knowledgeSection]);
    setSaving('applicability');
    try {
      await knowledgeApi.applicability(knowledgeSection, isApplicable);
      setNotApplicable((current) => ({ ...current, [knowledgeSection]: !isApplicable }));
      await loadOverview();
      showNotice('Knowledge preference saved.');
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const disconnectWebsite = async () => {
    if (readOnly || !await confirm('Disconnect this website? PDFs imported from this website will also be deleted, and the AI will stop using them.')) return;
    setSaving('website-delete');
    try {
      await knowledgeApi.removeWebsite();
      await refreshKnowledgeList();
      setEditor((current) => ({ ...current, website_url: '' }));
      setWebsiteRefreshVersion((current) => current + 1);
      try { await fetchDocuments({ silent: true }); } catch { /* existing Documents error UI handles this */ }
      showNotice('Website disconnected. Imported website PDFs were also removed.');
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const changePromotionStatus = async (item) => {
    if (readOnly) return;
    setSaving('promotion-toggle');
    try {
      await knowledgeApi.update('Promotions', item.id, { is_active: !item.is_active });
      await refreshKnowledgeList();
      showNotice('Promotion updated.');
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const sendTestMessage = async (message) => {

    if (
      testActionLock.current ||
      testSending
    ) return;

    if (
      !supportedTestChannel(testChannel) ||

      !['active', 'handover']
        .includes(testSessionStatus) ||

      !testSessionMine
    ) {
      showNotice(
        'This session is read-only or its channel is unavailable. Select New test.',
        'error'
      );

      return;
    }

    testActionLock.current = true;

    setTestText('');

    setTestSending(true);

    setTestProgress(
      'Connecting to the Test AI sandbox…'
    );

    try {

      let sessionId = testSessionId;

      /* CREATE CHANNEL-SPECIFIC SESSION */

      if (!sessionId) {
        const created =
          await testAiApi.createSession(
            testChannel
          );

        if (!created?.id) {
          throw new Error(
            'Test AI did not return a session ID.'
          );
        }

        sessionId = created.id;

        setTestSessionId(sessionId);

        setTestChannel(
          created.channel || ''
        );

        setTestSessionStatus(
          created.status || 'unknown'
        );

        setTestSessionMine(
          created.is_mine === true
        );

        refreshTestSessions();

        if (
          created.channel !== testChannel ||

          created.is_mine !== true ||

          !['active', 'handover']
            .includes(created.status)
        ) {
          throw new Error(
            'The server did not confirm the requested test session. Refresh history.'
          );
        }
      }

      /* REUSE IDEMPOTENCY ID ON RETRY */

      const previous =
        testPending.current?.text === message &&

        testPending.current?.sessionId ===
          sessionId

          ? testPending.current

          : null;

      const clientId =
        previous?.id ||
        crypto.randomUUID();

      testPending.current = {
        text: message,
        id: clientId,
        sessionId,
      };

      setTestMessages(rows => {
        const clean =
          rows.filter(
            row => row.role !== 'error'
          );

        return clean.some(
          row =>
            row.clientMessageId === clientId
        )

          ? clean

          : [
              ...clean,

              {
                role: 'user',
                text: message,
                clientMessageId: clientId,
              },
            ];
      });

      /* STREAM CHECKED ANSWER */

      let response;

      try {
        response =
          await testAiApi.streamMessage(
            sessionId,

            clientId,

            message,

            eventName =>
              setTestProgress(
                STREAM_PROGRESS[eventName] ||
                'Preparing your answer…'
              )
          );

      } catch (streamError) {

        if (
          !shouldRetryAsJson(streamError) &&

          streamError?.code !==
            'TEST_AI_409_BUSY'
        ) {
          throw streamError;
        }

        setTestProgress(
          'Resuming the saved answer…'
        );

        response =
          await recoverChatResult(
            () => testAiApi.message(
              sessionId,
              clientId,
              message
            ),

            setTestProgress
          );
      }

      /* RECOVER INCOMPLETE STREAM */

      if (!response?.reply) {
        response =
          await recoverChatResult(
            () => testAiApi.message(
              sessionId,
              clientId,
              message
            ),

            setTestProgress
          );
      }

      if (
        !response?.reply?.id ||

        typeof response.reply.content !==
          'string' ||

        !response.reply.content.trim()
      ) {
        throw new Error(
          'Answer still processing. Retry the same message to safely resume.'
        );
      }

      if (
        response.session_id &&
        response.session_id !== sessionId
      ) {
        throw new Error(
          'The backend returned a different session.'
        );
      }

      testPending.current = null;

      /* JSON AND SSE USE THE SAME MAPPING */

      const reply =
        mapTestMessage({
          ...response.reply,

          role: 'assistant',
        });

      setTestMessages(rows => {

        const clean = rows

          .filter(
            row => row.role !== 'error'
          )

          .map(row =>
            row.clientMessageId === clientId

              ? {
                  ...row,

                  id:
                    response.customer_message_id ||
                    row.id,
                }

              : row
          );

        return clean.some(
          row => row.id === reply.id
        )

          ? clean.map(row =>
              row.id === reply.id
                ? reply
                : row
            )

          : [
              ...clean,
              reply,
            ];
      });

      refreshTestSessions();

    } catch (error) {

      if (
        error.code ===
        'TEST_AI_409_SESSION_CLOSED'
      ) {
        setTestSessionStatus('closed');
      }

      setTestText(message);

      setTestMessages(rows => [
        ...rows.filter(
          row => row.role !== 'error'
        ),

        {
          role: 'error',
          text: getError(error),
        },
      ]);

      showNotice(
        getError(error),
        'error'
      );

    } finally {

      testActionLock.current = false;

      setTestProgress('');

      setTestSending(false);
    }
  };

  /* RESET TEST — KEEP CHANNEL */

  const resetTest = async () => {
    if (
      testActionLock.current ||

      testSending ||


      !testSessionMine ||
      !supportedTestChannel(testChannel) ||
      !['active', 'handover'].includes(testSessionStatus)
    ) return;

    if (!testSessionId) {
      newTest();
      return;
    }

    if (
      !await confirm(
        'Reset this test? The current session will be closed and kept in history.'
      )
    ) return;

    testActionLock.current = true;

    setTestOperation('reset');

    try {
      const result =
        await testAiApi.reset(
          testSessionId
        );

      const next =
        result?.session;

      if (!next?.id) {
        setTestSessionStatus('unknown');

        throw new Error(
          'Reset returned without a session. Refresh history.'
        );
      }

      setTestSessionId(next.id);

      setTestChannel(
        next.channel || ''
      );

      setTestSessionStatus(
        next.status || 'unknown'
      );

      setTestSessionMine(
        next.is_mine === true
      );

      testPending.current = null;

      setTestMessages([]);

      setTestExplanations({});

      setTestText('');

      refreshTestSessions();

      if (next.channel !== testChannel) {

        showNotice(
          'The reset session returned a different channel. Review before sending.',
          'warning'
        );

      } else {

        showNotice(
          'Test session reset. No real booking or order was made.'
        );
      }

    } catch (error) {
      showNotice(
        getError(error),
        'error'
      );

    } finally {
      testActionLock.current = false;

      setTestOperation('');
    }
  };

  /* DELETE TEST SESSION */

  const deleteTestSession = async () => {

    if (
      !testSessionId ||

      testActionLock.current ||

      testSending ||


      readOnly
    ) return;

    if (
      !await confirm(
        'Permanently delete this Test AI session and all its messages?'
      )
    ) return;

    testActionLock.current = true;

    setTestOperation('delete');

    try {
      await testAiApi.remove(
        testSessionId
      );

      testPending.current = null;

      setTestSessionId('');

      setTestSessionStatus('active');

      setTestSessionMine(true);

      setTestChannel('webchat');

      setTestMessages([]);

      setTestExplanations({});

      setTestText('');

      refreshTestSessions();

      showNotice(
        'Test AI session deleted.'
      );

    } catch (error) {

      showNotice(
        getError(error),
        'error'
      );

    } finally {

      testActionLock.current = false;

      setTestOperation('');
    }
  };

  const explainTestReply = async (message) => {
    if (!testSessionId || !message.id || readOnly) return;
    try {
      const explanation = await testAiApi.explain(testSessionId,message.id);
      setTestExplanations((current) => ({...current,[message.id]:explanation}));
    } catch (error) { showNotice(getError(error),'error'); }
  };

  const submitTest = (event) => {
    event.preventDefault();
    const message = testText.trim();
    if (!message || testSending || testOperation || testActionLock.current) return;
    if (message.length > 20000) { showNotice('Message must be 20,000 characters or fewer.', 'error'); return; }
    sendTestMessage(message);
  };

  const checkKnowledge = async (event) => {
    event.preventDefault();
    const question = lookup.question.trim();
    if (!question || saving === 'lookup') return;
    if (question.length > 2000) { showNotice('Question must be 2,000 characters or fewer.', 'error'); return; }
    setSaving('lookup');
    setLookup(current => ({ ...current, result: '' }));
    try {
      const result = await knowledgeApi.testRetrieval(question);
      if (!Array.isArray(result?.results)) throw new Error('Invalid retrieval response.');
      const display = result.no_relevant_knowledge || !result.results.length
        ? 'No relevant knowledge found for this question.'
        : result.results.map((item, index) => `${index + 1}. ${item.title || item.source_type}\n${item.content || ''}`).join('\n\n');
      setLookup(current => ({ ...current, result: display }));
      if (result.degraded) showNotice('Semantic search is unavailable; keyword matching was used.', 'info');
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const submitKnowledge = async (event) => {
    event.preventDefault();
    if (readOnly) { showNotice('Agent role has read-only access.'); return; }
    storeFieldErrors('knowledge',null);
    setSaving('knowledge');
    try {
      if (knowledgeSection === 'Website') {
        await knowledgeApi.saveWebsite(editor.website_url.trim());
        showNotice('Website submitted. Crawling/processing status will update in Knowledge Explorer.');
      } else {
        let body;
        if (knowledgeSection === 'FAQs') {
          body = { question: editor.question.trim(), answer: editor.answer.trim() };
        } else if (knowledgeSection === 'Promotions') {
          body = {
            title: editor.title.trim(), details: editor.content.trim(),
            valid_until: editor.valid_until || null, is_active: editor.is_active,
          };
        } else if (knowledgeSection === 'Chat Training') {
          body = { title: editor.title.trim(), training_notes: editor.content.trim() };
        } else { throw new Error('This knowledge section does not support this form.'); }
        if (editingKnowledgeId) await knowledgeApi.update(knowledgeSection, editingKnowledgeId, body);
        else await knowledgeApi.create(knowledgeSection, body);
        showNotice(editingKnowledgeId ? 'Entry updated.' : 'Entry created.');
      }
      setEditingKnowledgeId(null);
      setEditor(initialEditor);
      await refreshKnowledgeList();
    } catch (error) { storeFieldErrors('knowledge',error); showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const uploadDocument = async (event) => {
    event.preventDefault();
    if (readOnly) { showNotice('Agent role has read-only access.'); return; }
    if (!documentFile || !editor.document_title.trim()) {
      showNotice('Document title and file are required.'); return;
    }
    if (documentFile.size > 10 * 1024 * 1024) {
      showNotice('Maximum file size is 10 MB.'); return;
    }
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(documentFile.type)) {
      showNotice('Supported files: PDF, PNG, JPG, JPEG and WebP.'); return;
    }
    const formData = new FormData();
    formData.append('file', documentFile);
    formData.append('title', editor.document_title.trim());
    formData.append('description', editor.document_description.trim());
    formData.append('allow_whatsapp_share', String(editor.share_on_whatsapp));
    storeFieldErrors('document',null);
    setSaving('document');
    try {
      await knowledgeApi.uploadDocument(formData);
      documentsFollowupPollsRef.current = 12;
      setDocumentFile(null);
      if (documentInputRef.current) documentInputRef.current.value = '';
      setEditor((current) => ({ ...current, document_title: '', document_description: '', share_on_whatsapp: false }));
      showNotice('Document uploaded. Backend extraction/indexing is now processing it.');
      // Refresh errors must not be mistaken for a failed upload.
      try { await refreshKnowledgeList(); }
      catch (error) { showNotice(`Upload succeeded, but refreshing the list failed: ${getError(error)}`, 'warning'); }
    } catch (error) { storeFieldErrors('document',error); showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const downloadDocument = (documentId) => {
    // Obtain a new short-lived signed link for every download.
    openPrivateDocument(
      () => knowledgeApi.downloadDocument(documentId),
      (error) => showNotice(getError(error), 'error')
    );
  };

  const reviewDocumentInExplorer = (item) => {
    setReviewDocumentTarget({
      id: item.id || item.document_id,
      knowledge_item_id: item.knowledge_item_id,
      source_type: 'document',
      title: item.title || item.file_name || 'Document',
    });
    changeTab('what-ai-knows', 'bb2-brain-knowledge-explorer');
  };

  const saveDocumentDetails = async (event) => {
    event.preventDefault();
    if (!documentEditingId || readOnly) return;
    if (!documentEditForm.title.trim()) {
      showNotice('A document title is required.', 'error');
      return;
    }
    storeFieldErrors('document-details',null);
    setSaving('document-details');
    try {
      await knowledgeApi.update('Documents', documentEditingId, {
        title: documentEditForm.title.trim(),
        description: documentEditForm.description.trim() || null,
        allow_whatsapp_share: documentEditForm.allow_whatsapp_share,
      });
      setDocumentEditingId(null);
      showNotice('Document details saved.');
      try { await refreshKnowledgeList(); }
      catch (error) { showNotice(`Saved, but list refresh failed: ${getError(error)}`, 'warning'); }
    } catch (error) { storeFieldErrors('document-details',error); showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };
  const beginDocumentEdit = (item) => {
    setDocumentEditingId(item.id || item.document_id);
    setDocumentEditForm({
      title: item.title || '',
      description: item.description || '',
      allow_whatsapp_share: Boolean(item.allow_whatsapp_share),
    });
  };

  const deleteDocument = async (item) => {
    if (readOnly || !await confirm(item.source_url
      ? `Delete ${item.title || item.file_name}? This PDF came from your website. The AI will stop using it and it will not be imported again automatically.`
      : `Delete ${item.title || item.file_name}?`)) return;
    setSaving('delete-document');
    try {
      await knowledgeApi.remove('Documents', item.id || item.document_id);
      showNotice('Document deleted.');
      try { await refreshKnowledgeList(); }
      catch (error) { showNotice(`Deleted, but list refresh failed: ${getError(error)}`, 'warning'); }
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const updateDocumentSharing = async (item, allowed) => {
    if (readOnly) return;
    setSaving(`document-${item.id || item.document_id}`);
    try {
      await knowledgeApi.update('Documents', item.id || item.document_id, { allow_whatsapp_share: allowed });
      showNotice('File-sharing preference updated.');
      try { await refreshKnowledgeList(); }
      catch (error) { showNotice(`Saved, but list refresh failed: ${getError(error)}`, 'warning'); }
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  // Needs Attention depends ONLY on real business information,
  // not on whether the Free Plan has started.
  const serverAttention = Array.isArray(
    overview?.needs_attention
  )
    ? overview.needs_attention
    : Array.isArray(overview?.attention_items)
      ? overview.attention_items
      : null;

  const attention = (serverAttention || []).map(item => typeof item === 'string' ? {message:item} : item);

  const attentionAction = (item) => {
    const specified = item.target_tab;
    if (specified === 'hours') { changeTab('hours-staff'); return; }
    if (specified === 'ai_behaviour') { changeTab('setup','ai-behaviour'); return; }
    if (specified === 'knowledge') {
      if (String(item.key || '').startsWith('website_')) setKnowledgeSection('Website');
      changeTab('knowledge'); return;
    }
    if (specified === 'setup') { changeTab('setup'); return; }
    const text = String(
      item.message ||
      item.title ||
      item.description ||
      ''
    );

    if (/hour|time/i.test(text)) {
      changeTab('hours-staff');
    } else if (/faq|knowledge/i.test(text)) {
      setKnowledgeSection('FAQs');
      changeTab('knowledge');
    } else if (/service|product/i.test(text)) {
      changeTab('setup');
    } else {
      changeTab('setup');
    }
  };


  const reviewWebsiteInExplorer = (item) => {
    setReviewDocumentTarget({
      knowledge_item_id: item.id || item.item_id,
      source_type: 'website',
      title: item.title || 'Business website',
    });
    changeTab('what-ai-knows', 'bb2-brain-knowledge-explorer');
  };

  const knownCards = [
    {
      title: 'Business profile',
      icon: 'Building2',
      value: 'Open Setup',
      detail:
        overview?.business_description ||
        'Your business description and details.',
      action: () => changeTab('setup'),
    },
    {
      title: 'Opening hours',
      icon: 'Clock3',
      value: 'View schedule',
      detail: 'Weekly working hours and availability.',
      action: () => changeTab('hours-staff'),
    },
    {
      title: 'Services',
      icon: 'ListChecks',
      value: overview?.services_count ?? '—',
      detail: [

        overview?.always_knows?.services?.active_count != null

          ? 'Active: ' +
              overview.always_knows.services.active_count

          : '',

        overview?.always_knows?.services?.ai_ready_count != null

          ? 'AI ready: ' +
              overview.always_knows.services.ai_ready_count

          : '',

        overview?.always_knows?.services?.bookable_count != null

          ? 'Bookable: ' +
              overview.always_knows.services.bookable_count

          : '',

      ].filter(Boolean).join(' · ') ||

        'Service knowledge counts were not returned.',
      action: null,
    },
    {
      title: 'Products',
      icon: 'Package',
      value: overview?.products_count ?? '—',
      detail: [

        overview?.always_knows?.products?.active_count != null

          ? 'Active: ' +
              overview.always_knows.products.active_count

          : '',

        overview?.always_knows?.products?.ai_ready_count != null

          ? 'AI ready: ' +
              overview.always_knows.products.ai_ready_count

          : '',

      ].filter(Boolean).join(' · ') ||

        'Product knowledge counts were not returned.',
      action: null,
    },
    {
      title: 'Stored documents',
      icon: 'FileText',
      value: overview?.documents_count ?? '—',
      detail: 'Total uploaded documents; only approved, AI-ready versions can answer customer questions.',
      action: () => {
        setKnowledgeSection('Documents');
        changeTab('knowledge');
      },
    },
    {
      title: 'Personality and instructions',
      icon: 'Bot',
      value:
        overview?.ai_behaviour_summary ||
        (overview?.ai_behaviour_configured
          ? 'Configured'
          : 'Not configured'),
      detail:
        'Language, tone and special instructions.',
      action: () => changeTab('setup'),
    },
  ];

  const liveSourceCards = [
    {
      key: 'appointment_availability',

      title: 'Appointment availability',

      icon: 'CalendarDays',

      detail:
        'Live booking availability from your schedule.',
    },

    {
      key: 'customer_order_tracking',

      title: 'Customer order tracking',

      icon: 'Package',

      detail:
        'Customer-specific order lookup, subject to channel rules and verification.',
    },

    {
      key: 'customer_booking_tracking',

      title: 'Customer booking tracking',

      icon: 'CalendarCheck',

      detail:
        'Customer-specific appointment lookup, subject to channel rules and verification.',
    },
  ];


  const updateEditor = (key, value) => {
    setEditor((current) => ({
      ...current,
      [key]: value,
    }));
  };

  const closeModal = () => {
    storeFieldErrors('modal',null);
    setErrors(old=>({...old,modal:''}));
    setModal('');
    setEditingStaffId(null);
    setEditingLocationId(null);
    setStaffForm(initialStaff);
    setLocationForm(initialLocation);
  };

  const openStaff = (item = null) => {
    setEditingStaffId(item?.id || null);
    setStaffForm(item ? {
      name: item.name || '', role: item.role || '', phone: item.phone || '',
      hours_mode: item.working_hours_type === 'own_hours' ? 'own' : 'business',
      location_id: item.location_id || '',
      is_active: item.is_active !== false,
      custom_hours: normaliseHours(item.custom_hours || hours),
    } : { ...initialStaff, custom_hours: normaliseHours(hours) });
    setModal('staff');
  };
  const openLocation = (item = null) => {
    setEditingLocationId(item?.id || null);
    setLocationForm(item ? {
      name: item.name || '', address: item.address || '',
      phone: item.phone || '', notes: item.notes || '',
      timezone: item.timezone || '',
      hours_type: item.hours_type || 'same_as_business',
      is_primary: Boolean(item.is_primary),
    } : { ...initialLocation, timezone: setup.timezone || '' });
    setLocationCustomHours(normaliseHours(hours));
    setModal('location');
    // Load the exact business/location schedule as the starting point.
    // GET /hours without location_id returns default business hours.
    businessHoursApi.request(item ? { query: { location_id: item.id } } : {})
      .then((result) => setLocationCustomHours(normaliseHours(result)))
      .catch((error) => showNotice(`Could not preload location hours: ${getError(error)}`));
  };

  const deleteEntity = async (api, resource, item, setItems) => {
    if (readOnly || !await confirm(`Delete ${item.name}?`)) return;
    setSaving(`delete-${resource}`);
    try {
      await api.request({ method: 'DELETE', id: item.id });
      setItems((previous) => previous.filter((row) => row.id !== item.id));
      showNotice(`${resource} deleted.`);
    } catch (error) { showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  const saveModal = async (event) => {
    event.preventDefault();
    if (readOnly) { showNotice('Agent role has read-only access.'); return; }
    if (saving) return;
    setErrors(old=>({...old,modal:''}));
    storeFieldErrors('modal',null);
    setSaving(modal);
    try {
      if (modal === 'staff') {
        const body = {
          name: staffForm.name.trim(), role: staffForm.role.trim(),
          phone: staffForm.phone.trim() || null,
          location_id: staffForm.location_id || null,
          working_hours_type: staffForm.hours_mode === 'own' ? 'own_hours' : 'same_as_business',
          custom_hours: staffForm.hours_mode === 'own' ? hoursAsPayload(staffForm.custom_hours).schedule : null,
          is_active: staffForm.is_active,
        };
        await staffApi.request({ method: editingStaffId ? 'PATCH' : 'POST', id: editingStaffId || undefined, body });
        const result = await staffApi.request();
        setStaff(records(result, 'staff'));
      } else if (modal === 'location') {
        // Validate 7-day hours BEFORE creating a new location, preventing
        // partially created locations for invalid local form values.
        const schedule = locationForm.hours_type === 'own_hours'
          ? hoursAsPayload(locationCustomHours) : null;
        const body = {
          ...locationForm,
          name: locationForm.name.trim(), address: locationForm.address.trim(),
          phone: locationForm.phone.trim() || null,
          notes: locationForm.notes.trim() || null,
          timezone: locationForm.timezone || null,
        };
        const result = await locationsApi.request({
          method: editingLocationId ? 'PATCH' : 'POST',
          id: editingLocationId || undefined,
          body,
        });
        const savedId = editingLocationId || result?.id || result?.location?.id;
        if (!editingLocationId && savedId) setEditingLocationId(savedId);
        if (schedule) {
          if (!savedId) throw new Error('Location was saved, but its ID was not returned. Reload Locations to set custom hours.');
          // A location with own_hours inherits a copy of business hours when
          // first saved, then receives its user-edited 7-day schedule.
          await businessHoursApi.request({
            method: 'PUT', query: { location_id: savedId }, body: schedule,
          });
        }
        const updated = await locationsApi.request();
        setLocations(records(updated, 'locations'));
      }
      showNotice('Changes saved.');
      closeModal();
    } catch (error) { storeFieldErrors('modal',error); setErrors(old=>({...old,modal:getError(error)})); showNotice(getError(error), 'error'); }
    finally { setSaving(''); }
  };

  return (
    <div className="bb2-brain bb-admin-platform-brain">
      <PageHeader
        title="Bellbee AI Brain"
        description="Manage the official Bellbee assistant. Platform workspace only."
      />

      {Notice}
      {dialog}

      <nav
        className="bb2-brain-tabs"
        aria-label="AI Brain sections"
      >
        {brainTabs.map(([title, value, icon]) => (
          <button
            type="button"
            key={value}
            className={tab === value ? 'active' : ''}
            onClick={() => changeTab(value)}
            aria-current={
              tab === value ? 'page' : undefined
            }
          >
            <Icon name={icon} size={15} />
            {title}
          </button>
        ))}
      </nav>

      {/* WHAT AI KNOWS */}
      {tab === 'what-ai-knows' && (
        <div className="bb2-overview-columns">
          <div className="bb2-overview-content">
            <h2>Your business knowledge overview</h2>
            {overviewSource !== 'advanced' && <p className="bb2-phase1-notice">Detailed What AI Knows overview is not available; showing available knowledge counts.</p>}
            {overviewError && (
              <div className="bb2-error" role="status">
                {overviewError}
                <button
                  type="button"
                  onClick={loadOverview}
                >
                  Retry
                </button>
              </div>
            )}

            <div className="bb2-attention-head">
              NEEDS ATTENTION ({attention.length})
            </div>

            {overviewLoading ? (
              <p className="bb2-muted">
                Checking your business knowledge…
              </p>
            ) : (
              attention.map((item, index) => {
                const message =
                  item.message ||
                  item.title ||
                  item.description ||
                  '';

                const informational =
                  item.level === 'info' ||
                  item.severity === 'info';

                return (
                  <div
                    key={item.id || index}
                    className={`bb2-attention ${
                      informational ? 'info' : ''
                    }`}
                  >
                    <Icon
                      name={
                        informational
                          ? 'Info'
                          : 'TriangleAlert'
                      }
                      size={17}
                    />

                    <span>{message}</span>

                    <button
                      type="button"
                      className="bb2-soft-button"
                      onClick={() =>
                        attentionAction(item)
                      }
                    >
                      Fix
                    </button>

                  </div>
                );
              })
            )}

            {overview && !overviewLoading && !serverAttention && <p className="bb2-muted">Attention status not returned by the backend.</p>}
            {overview && serverAttention &&
              !overviewLoading &&
              attention.length === 0 && (
                <p className="bb2-muted">
                  No items need attention right now.
                </p>
              )}

            <section className="bb2-section">
              <h2>Always knows</h2>

              <p className="bb2-muted">
                This information is read by your AI when the backend AI engine is enabled.
              </p>

              <div className="bb2-knows-grid">
                {knownCards.map((card) => (
                  <article
                    className="bb2-know-card"
                    key={card.title}
                  >
                    <div>
                      <span className="bb2-small-icon">
                        <Icon
                          name={card.icon}
                          size={17}
                        />
                      </span>

                      <div>
                        <strong>{card.title}</strong>
                        <small>
                          {String(card.value)}
                        </small>
                      </div>

                      {card.action && <button type="button" title={`Edit ${card.title}`} onClick={card.action}><Icon name="Pencil" size={16}/></button>}
                    </div>

                    <p>{card.detail}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="bb2-section">

              <h2>Live data sources</h2>

              <p className="bb2-muted">
                Availability is reported by the backend.
                These are backend-reported capabilities, not confirmation of a live website chatbot connection.
              </p>

              <div className="bb2-knows-grid">

                {liveSourceCards.filter(card => Object.prototype.hasOwnProperty.call(overview?.live_sources || {},card.key)).map(card => {

                  const enabled =
                    overview?.live_sources?.[
                      card.key
                    ]?.enabled;

                  const status =

                    overviewLoading

                      ? 'Checking…'

                      : enabled === true

                        ? 'Available'

                        : enabled === false

                          ? 'Unavailable'

                          : 'Not reported';

                  return (
                    <article
                      key={card.key}
                      className="bb2-know-card"
                    >
                      <div>

                        <span className="bb2-small-icon">
                          <Icon
                            name={card.icon}
                            size={17}
                          />
                        </span>

                        <div>
                          <strong>
                            {card.title}
                          </strong>

                          <small>
                            {status}
                          </small>
                        </div>

                      </div>

                      <p>{card.detail}</p>

                    </article>
                  );
                })}

              </div>

            </section>

            <section className="bb2-section">
              <h2>Looks up when relevant</h2>

              <p className="bb2-muted">
                Review indexed knowledge, processing status, and sources the AI may use.
              </p>

              <BrainKnowledgeExplorer
                readOnly={readOnly}
                notify={showNotice}
                reviewDocument={reviewDocumentTarget}
                onKnowledgeChanged={() => {
                  fetchDocuments({ silent: true }).catch(() => {});
                  loadOverview();
                }}
              />
            </section>

            <section className="bb2-section">
              <h2>Try a question</h2>
              <p className="bb2-muted">Shows relevant knowledge, not a generated answer.</p>

              <p className="bb2-muted">
                See what your AI would read before
                answering a customer.
              </p>

              <form
                className="bb2-search-form"
                onSubmit={checkKnowledge}
              >
                <input
                  placeholder="e.g. Do you deliver on Sundays?"
                  value={lookup.question}
                  disabled={saving === 'lookup'}
                  maxLength={2000}
                  onChange={(event) =>
                    setLookup((current) => ({
                      ...current,
                      question: event.target.value,
                    }))
                  }
                />

                <button
                  className="bb2-main-button"
                  disabled={saving === 'lookup'}
                >
                  <Icon name="Search" size={15} />

                  {saving === 'lookup'
                    ? 'Checking…'
                    : 'Check'}
                </button>
              </form>

              {lookup.result && (
                <div className="bb2-result">
                  {lookup.result}
                </div>
              )}
            </section>

            <details className="bb2-rules">
              <summary>
                <Icon
                  name="ShieldCheck"
                  size={16}
                />
                Rules your AI always follows
              </summary>

              <p>
                Business instructions and opening
                hours are used when answering customers.
                Update these in Setup and Hours &amp;
                Staff.
              </p>
            </details>
          </div>

        </div>
      )}

      {tab === 'platform-profile' && <PlatformProfile notify={showNotice} />}
      {/* SETUP */}
      {tab === 'setup' && (
        <div className="bb2-brain-page-content">
          <section className="bb2-section">
            <h2>Business info</h2>

            <p className="bb2-muted">
              Basic details about your business,
              used to personalise AI responses.
            </p>

            {errors.setup && (
              <p className="bb2-error">
                {errors.setup}
              </p>
            )}

            <div className="bb2-form-with-help">
              <form
                className="bb2-form-grid"
                onSubmit={(event) => {
                  event.preventDefault();

                  saveResource(
                    'setup', brainSetupApi, 'PUT',
                    {
                      business_name: setup.business_name.trim(),
                      industry: setup.industry?.trim() || null,
                      business_description: setup.business_description?.trim() || null,
                      timezone: setup.timezone || null,
                    }
                  );
                }}
              >
                <Field title="Business name *" wide>
                  <input
                    className="bb2-control"
                    required
                    value={setup.business_name}
                    onChange={(event) =>
                      updateSetup(
                        'business_name',
                        event.target.value
                      )
                    }
                  />
                {fieldError('setup', 'business_name')}
                </Field>

                <Field title="Industry">
                  <input
                    className="bb2-control"
                    placeholder="Select or enter your business type"
                    maxLength={100}
                    value={setup.industry || ''}
                    onChange={(event) =>
                      updateSetup(
                        'industry',
                        event.target.value
                      )
                    }
                  />
                {fieldError('setup', 'industry')}
                </Field>

                <Field
                  title="Business phone number"
                  hint="Read-only platform business phone."
                >
                  <input
                    className="bb2-control"
                    value={setup.whatsapp_number || setup.business_phone || ''}
                    placeholder="No verified number returned"
                    readOnly
                  />
                </Field>

                <Field
                  title="Location / address"
                  wide
                >
                  <div className="bb2-readonly">
                    <Icon name="MapPin" size={16} />

                    {setup.business_address || setup.address || 'Not set yet'}

                    <button
                      type="button"
                      onClick={() => changeTab('platform-profile')}
                    >
                      Edit in Platform Profile
                    </button>
                  </div>
                </Field>

                <Field title="Business timezone" hint="IANA timezone used for opening hours and dates.">
                  <SelectField
                    disabled={readOnly}
                    value={setup.timezone || ''}
                    choices={[["", "Select your business timezone"], ...timezones]}
                    onChange={(value) => updateSetup('timezone', value)}
                  />
                {fieldError('setup', 'timezone')}
</Field>

                <Field
                  title="Business description"
                  wide
                >
                  <textarea
                    className="bb2-control"
                    rows={4}
                    maxLength={1000}
                    placeholder="Brief description of your business for the AI…"
                    value={
                      setup.business_description || ''
                    }
                    onChange={(event) =>
                      updateSetup(
                        'business_description',
                        event.target.value
                      )
                    }
                  />

                  <small className="bb2-count">
                    {
                      (
                        setup.business_description || ''
                      ).length
                    }/1000
                  </small>
                {fieldError('setup', 'business_description')}
                </Field>

                <button
                  className="bb2-main-button"
                  disabled={readOnly || !loadedResources.setup || Boolean(saving)}
                >
                  {saving === 'setup'
                    ? 'Saving…'
                    : 'Save changes'}
                </button>
              </form>

              <InfoCard title="Why this matters">
                Your business name appears in AI
                greetings. The description helps the
                AI understand what you offer. Be
                specific about your services.
              </InfoCard>
            </div>
          </section>

          <section className="bb2-section bb2-divider-section" id="ai-behaviour">
            <h2>AI behaviour</h2>
            {errors.behaviour && (
              <div
                className="bb2-error"
                role="alert"
              >
                {errors.behaviour}

                {!behaviourAvailable && (
                  <button
                    type="button"
                    className="bb2-soft-button"
                    disabled={!!saving}

                    onClick={() =>
                      setBehaviourReload(
                        value => value + 1
                      )
                    }
                  >
                    Reload settings
                  </button>
                )}

              </div>
            )}

            <p className="bb2-muted">
              Control how your AI agent communicates
              with customers.
            </p>

            <div className="bb2-form-with-help">
              <form
                className="bb2-form-grid"
                onSubmit={saveBehaviour}
              >
                <Field title="AI agent name">
                  <input
                    className="bb2-control"
                    maxLength={60}
                    required
                    value={setup.agent_name || ''}
                    onChange={(event) =>
                      updateSetup(
                        'agent_name',
                        event.target.value
                      )
                    }
                  />
                {fieldError('behaviour', 'agent_name')}
                </Field>

                <Field title="AI agent gender">
                  <SelectField
                    value={setup.agent_gender}
                    choices={[
                      'Not set',
                      'Female',
                      'Male',
                      'Neutral',
                    ]}
                    onChange={(value) =>
                      updateSetup(
                        'agent_gender',
                        value
                      )
                    }
                  />
                {fieldError('behaviour', 'gender')}
                </Field>

                <Field title="Reply language">
                  <SelectField
                    value={setup.reply_language}
                    choices={[
                      'Automatic',
                      'English',
                      'Urdu',
                      'Roman Urdu',
                      'Customer language',
                    ]}
                    onChange={(value) =>
                      updateSetup(
                        'reply_language',
                        value
                      )
                    }
                  />
                {fieldError('behaviour', 'reply_language')}
                </Field>

                <Field title="Tone">
                  <SelectField
                    value={setup.tone}
                    choices={[
                      'Friendly',
                      'Professional',
                      'Casual',
                      'Formal',
                    ]}
                    onChange={(value) =>
                      updateSetup('tone', value)
                    }
                  />
                {fieldError('behaviour', 'tone')}
                </Field>

                <Field title="Reply length">
                  <SelectField
                    value={setup.reply_length}
                    choices={[
                      'Short',
                      'Medium',
                      'Long',
                      'Balanced',
                    ]}
                    onChange={(value) =>
                      updateSetup(
                        'reply_length',
                        value
                      )
                    }
                  />
                {fieldError('behaviour', 'reply_length')}
                </Field>

                <Field
                  title="Stock shown to customers"
                  wide
                  hint="Controls stock disclosure in AI replies, not the actual stock quantity."
                >
                  <SelectField

                    value={
                      setup.stock_display
                    }

                    choices={[
                      [
                        '',
                        'Stock setting unavailable',
                      ],

                      [
                        'approximate',
                        'In stock / few left / out of stock (recommended)',
                      ],

                      [
                        'exact',
                        'Exact stock count',
                      ],

                    ].filter(
                      choice =>
                        choice[0] ||
                        !setup.stock_display
                    )}

                    disabled={
                      readOnly ||
                      !behaviourAvailable ||
                      !!saving ||
                      !setup.stock_display
                    }

                    onChange={value => {

                      updateSetup(
                        'stock_display',
                        value
                      );

                      setErrors(prev => ({
                        ...prev,
                        stock_display: '',
                      }));
                    }}
                  />

                  {errors.stock_display && (
                    <small
                      className="bb2-error"
                      role="alert"
                    >
                      {errors.stock_display}
                    </small>
                  )}

                  {behaviourAvailable &&
                    !setup.stock_display && (
                      <small>
                        The backend has not returned
                        a supported stock setting.
                      </small>
                    )}

                </Field>

                <Field
                  title="Custom instructions"
                  wide
                  hint="Greeting instructions apply to the first reply only. Website chat already has a welcome message."
                >
                  <textarea
                    className="bb2-control"
                    rows={4}
                    maxLength={4000}
                    placeholder="e.g. Always greet customers with Assalamualaikum…"
                    value={
                      setup.custom_instructions || ''
                    }
                    onChange={(event) =>
                      updateSetup(
                        'custom_instructions',
                        event.target.value
                      )
                    }
                  />
                {fieldError('behaviour', 'custom_instructions')}
                </Field>

                <Field
                  title="Goodbye message (optional)"
                  wide
                >
                  <input
                    className="bb2-control"
                    maxLength={500}
                    placeholder="Optional farewell message"
                    value={
                      setup.goodbye_message || ''
                    }
                    onChange={(event) =>
                      updateSetup(
                        'goodbye_message',
                        event.target.value
                      )
                    }
                  />
                {fieldError('behaviour', 'goodbye_message')}
                </Field>

                <button
                  className="bb2-main-button"
                  disabled={readOnly || !behaviourAvailable || saving === 'behaviour'}
                >
                  {saving === 'behaviour'
                    ? 'Saving…'
                    : 'Save AI settings'}
                </button>
              </form>

              <div>
                <InfoCard title="Tone & language">
                  Auto-detect handles mixed English
                  and Urdu conversations. Choose
                  Friendly for most businesses.
                </InfoCard>

                <InfoCard title="Custom instructions">
                  Add greetings, disclaimers or rules
                  the AI should always follow.
                </InfoCard>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* HOURS & STAFF */}
      {tab === 'hours-staff' && (
        <div className="bb2-brain-page-content">
          <section className="bb2-section">
            <h2>Working hours</h2>

            <p className="bb2-muted">
              When your business is open. The AI
              uses this to answer availability
              questions.
            </p>

            <div className="bb2-brain-location-filter">
              <Field title="Working hours for">
                <SelectField
                  value={hoursLocation}
                  choices={[
                    ['', 'Default business hours'],
                    ...locations.map((place) => [place.id, `${place.name}${place.is_primary ? ' (Primary)' : ''}`]),
                  ]}
                  onChange={setHoursLocation}
                />
              </Field>
              {hoursLocation && locations.find((place) => place.id === hoursLocation)?.hours_type === 'same_as_business' && (
                <p className="bb2-phase1-notice">This location inherits business hours. Select Own hours in Locations to customize its schedule.</p>
              )}
            </div>

            {errors.hours && (
              <p className="bb2-error">
                {errors.hours}
              </p>
            )}

            <div className="bb2-form-with-help">
              <div>
                <div className="bb2-week">
                  {hours.map((day) => (
                    <div
                      key={day.day}
                      className={`bb2-day ${
                        !day.enabled ? 'closed' : ''
                      }`}
                    >
                      <div className="bb2-day-top">
                        <label>
                          <input
                            type="checkbox"
                            disabled={hoursReadOnly}
                            checked={Boolean(day.enabled)}
                            onChange={(event) =>
                              updateDay(
                                day.day,
                                'enabled',
                                event.target.checked
                              )
                            }
                          />
                          {day.day}
                        </label>

                        {day.enabled ? (
                          <>
                            <label className="bb2-24h">
                              <input
                                type="checkbox"
                                disabled={hoursReadOnly}
                                checked={Boolean(
                                  day.is_24_hours
                                )}
                                onChange={(event) =>
                                  updateDay(
                                    day.day,
                                    'is_24_hours',
                                    event.target.checked
                                  )
                                }
                              />
                              24 hours
                            </label>

                            <button
                              type="button"
                              className="bb2-icon-btn"
                              title="Copy these hours to other days"
                              disabled={hoursReadOnly}
                              onClick={() =>
                                copyDay(day.day)
                              }
                            >
                              <Icon
                                name="Copy"
                                size={16}
                              />
                            </button>

                            {!day.is_24_hours && (
                              <>
                                <input
                                  type="time"
                                  disabled={hoursReadOnly}
                                  value={day.start_time}
                                  onChange={(event) =>
                                    updateDay(
                                      day.day,
                                      'start_time',
                                      event.target.value
                                    )
                                  }
                                />

                                <span>to</span>

                                <input
                                  type="time"
                                  disabled={hoursReadOnly}
                                  value={day.end_time}
                                  onChange={(event) =>
                                    updateDay(
                                      day.day,
                                      'end_time',
                                      event.target.value
                                    )
                                  }
                                />
                                <small>{day.start_time && day.end_time && day.end_time < day.start_time ? "Closes next day" : "Closes same day"}</small>
                              </>
                            )}
                          </>
                        ) : (
                          <span className="bb2-muted">
                            Closed
                          </span>
                        )}
                      </div>

                      {day.enabled && (
                          <div className="bb2-breaks">
                            {day.breaks.map(
                              (breakItem, index) => (
                                <div key={index}>
                                  <span>Break</span>

                                  <input
                                    type="time"
                                    disabled={hoursReadOnly}
                                    value={shortTime(
                                      breakItem.start_time
                                    )}
                                    onChange={(event) =>
                                      updateBreak(
                                        day.day,
                                        index,
                                        'start_time',
                                        event.target.value
                                      )
                                    }
                                  />

                                  <span>to</span>

                                  <input
                                    type="time"
                                    disabled={hoursReadOnly}
                                    value={shortTime(
                                      breakItem.end_time
                                    )}
                                    onChange={(event) =>
                                      updateBreak(
                                        day.day,
                                        index,
                                        'end_time',
                                        event.target.value
                                      )
                                    }
                                  />

                                  <button
                                    type="button"
                                    aria-label="Remove break"
                                    disabled={hoursReadOnly}
                                    onClick={() =>
                                      removeBreak(
                                        day.day,
                                        index
                                      )
                                    }
                                  >
                                    <Icon
                                      name="X"
                                      size={14}
                                    />
                                  </button>
                                </div>
                              )
                            )}

                            <button
                              type="button"
                              disabled={hoursReadOnly}
                              onClick={() =>
                                addBreak(day.day)
                              }
                            >
                              + Add a break
                            </button>
                          </div>
                        )}
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="bb2-main-button"
                  disabled={hoursReadOnly || !loadedResources.hours || Boolean(saving)}
                  onClick={saveHours}
                >
                  {saving === 'hours'
                    ? 'Saving…'
                    : 'Save hours'}
                </button>
              </div>

              <InfoCard title="How hours are used">
                When a customer asks whether you're
                open, the AI checks these hours.
                Mark 24 hours for an always-open day,
                or add breaks to block times.
              </InfoCard>
            </div>
          </section>

          <section className="bb2-two-panels bb2-divider-section">
            <div className="bb2-card">
              <h2>Booking rules</h2>

              <p className="bb2-muted">
                How opening hours become the times
                offered to customers.
              </p>

              {errors.rules && (
                <p className="bb2-error">
                  {errors.rules}
                </p>
              )}

              <div className="bb2-form-grid">
                <Field title="Offer a time">
                  <SelectField
                    value={rules.offer_time}
                    choices={[
                      "Each service's own length",
                      'First available',
                      '15 minutes',
                      '30 minutes',
                      '60 minutes',
                    ]}
                    onChange={(value) =>
                      setRules((current) => ({
                        ...current,
                        offer_time: value,
                      }))
                    }
                  />
                {fieldError('rules', 'offer_time')}
</Field>

                <Field title="Gap between appointments">
                  <SelectField
                    value={rules.booking_gap}
                    choices={[
                      'No gap',
                      '5 minutes',
                      '10 minutes',
                      '15 minutes',
                      '30 minutes',
                    ]}
                    onChange={(value) =>
                      setRules((current) => ({
                        ...current,
                        booking_gap: value,
                      }))
                    }
                  />
                {fieldError('rules', 'gap_between_appointments')}
</Field>

                <Field title="Minimum notice">
                  <SelectField
                    value={rules.minimum_notice}
                    choices={[
                      'No minimum',
                      '1 hour',
                      '2 hours',
                      '4 hours',
                      '24 hours',
                    ]}
                    onChange={(value) =>
                      setRules((current) => ({
                        ...current,
                        minimum_notice: value,
                      }))
                    }
                  />
                {fieldError('rules', 'minimum_notice_hours')}
</Field>

                <Field title="How far ahead">
                  <SelectField
                    value={rules.book_ahead}
                    choices={[
                      'No limit',
                      '7 days',
                      '14 days',
                      '30 days',
                      '60 days',
                    ]}
                    onChange={(value) =>
                      setRules((current) => ({
                        ...current,
                        book_ahead: value,
                      }))
                    }
                  />
                {fieldError('rules', 'how_far_ahead_days')}
</Field>

                <Field title="Customers at the same time">
                  <input
                    className="bb2-control"
                    type="number"
                    min={1}
                    max={100}
                    value={
                      rules.concurrent_customers
                    }
                    onChange={(event) =>
                      setRules((current) => ({
                        ...current,
                        concurrent_customers:
                          event.target.value,
                      }))
                    }
                  />
                </Field>
              </div>

              {(!Number.isInteger(Number(rules.concurrent_customers)) || Number(rules.concurrent_customers) < 1 || Number(rules.concurrent_customers) > 100) && <p className="bb2-error" role="alert">Customers at the same time must be a whole number from 1 to 100.</p>}
              <button
                type="button"
                className="bb2-main-button"
                disabled={readOnly || !loadedResources.rules || Boolean(saving) || !Number.isInteger(Number(rules.concurrent_customers)) || Number(rules.concurrent_customers) < 1 || Number(rules.concurrent_customers) > 100}
                onClick={() =>
                  saveResource(
                    'rules',
                    bookingRulesApi,
                    'PUT',
                      rulesAsPayload(rules)
                    )
                }
              >
                Save booking rules
              </button>
            </div>

            <div className="bb2-card">
              <h2>Closed days and special hours</h2>

              <p className="bb2-muted">
                A date that differs from your weekly
                hours, such as a holiday or a shorter
                day.
              </p>

              {closedDates.map((item) => (
                <div
                  className="bb2-saved-row"
                  key={item.id || item.date}
                >
                  <span>
                    {item.date} ·{' '}
                    {item.note || (item.is_closed_all_day ? 'Closed all day' : `${shortTime(item.open_time)}–${shortTime(item.close_time)}`)}
                  </span>

                  <button
                    type="button"
                    disabled={readOnly || saving === 'delete-date'}
                    onClick={async () => {
                      if (!item.id) {
                        showNotice(
                          'This date has no backend identifier.'
                        );
                        return;
                      }

                      if (!await confirm('Remove this special date?')) return;
                      setSaving('delete-date');

                      try {
                        await closedDatesApi.request({
                          method: 'DELETE',
                          id: item.id,
                        });

                        setClosedDates((current) =>
                          current.filter(
                            (entry) => entry !== item
                          )
                        );

                        showNotice('Date deleted.');
                      } catch (error) {
                        showNotice(getError(error), 'error');
                      } finally {
                        setSaving('');
                      }
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}

              <form
                className="bb2-form-grid"
                onSubmit={saveSpecialDate}
              >
                <Field title="Date">
                  <input
                    className="bb2-control"
                    type="date"
                    required
                    value={dateForm.date}
                    onChange={(event) =>
                      setDateForm((current) => ({
                        ...current,
                        date: event.target.value,
                      }))
                    }
                  />
                {fieldError('date', 'date')}
</Field>

                <Field title="That day">
                  <SelectField
                    value={dateForm.day_type}
                    choices={[
                      'Closed all day',
                      'Special opening hours',
                    ]}
                    onChange={(value) =>
                      setDateForm((current) => ({
                        ...current,
                        day_type: value,
                      }))
                    }
                  />
                </Field>

                {dateForm.day_type === 'Special opening hours' && <>
                  <Field title="Opening time *">
                    <input type="time" className="bb2-control" required value={dateForm.open_time}
                      onChange={(event) => setDateForm((current) => ({ ...current, open_time: event.target.value }))} />
                  {fieldError('date', 'open_time')}
</Field>
                  <Field title="Closing time *">
                    <input type="time" className="bb2-control" required value={dateForm.close_time}
                      onChange={(event) => setDateForm((current) => ({ ...current, close_time: event.target.value }))} />
                  {fieldError('date', 'close_time')}
</Field>
                </>}
                <Field
                  title="Note for customers (optional)"
                  wide
                >
                  <input
                    className="bb2-control"
                    maxLength={255}
                    placeholder="e.g. Public holiday"
                    value={dateForm.reason}
                    onChange={(event) =>
                      setDateForm((current) => ({
                        ...current,
                        reason: event.target.value,
                      }))
                    }
                  />
                {fieldError('date', 'note')}
</Field>

                <button
                  className="bb2-soft-button"
                  disabled={readOnly || saving === 'date'}
                >
                  Add date
                </button>
              </form>
            </div>
          </section>

          <section className="bb2-section bb2-divider-section">
            <div className="bb2-heading-with-action">
              <div>
                <h2>Staff members</h2>
                <p className="bb2-muted">
                  Staff the AI can assign appointments
                  to and answer questions about.
                </p>
              </div>

              <button
                type="button"
                className="bb2-main-button"
                onClick={() => openStaff()}
              >
                <Icon name="Plus" size={16} />
                Add staff
              </button>
            </div>

            {errors.staff && (
              <p className="bb2-error">
                {errors.staff}
              </p>
            )}

            {staff.length > 0 ? (
              staff.map((person) => (
                <div
                  className="bb2-saved-row"
                  key={
                    person.id ||
                    person.staff_id ||
                    person.name
                  }
                >
                  <span>
                    {person.name} ·{' '}
                    {person.role || 'Staff'}
                    {person.is_active === false ? ' · Inactive' : ''}
                  </span>
                  {!readOnly && <div className="bb2-brain-row-actions">
                    <button type="button" onClick={() => openStaff(person)}>Edit</button>
                    <button type="button" disabled={Boolean(saving)}
                      onClick={() => deleteEntity(staffApi, 'Staff', person, setStaff)}>Delete</button>
                  </div>}
                </div>
              ))
            ) : (
              <div className="bb2-empty">
                <Icon name="Users" size={26} />
                <strong>No staff members yet</strong>
                <p>
                  Add staff so the AI can assign
                  appointments.
                </p>

                <button
                  type="button"
                  className="bb2-main-button"
                  disabled={readOnly}
                  onClick={() => openStaff()}
                >
                  Add first staff member
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* LOCATIONS */}
      {tab === 'locations' && (
        <div className="bb2-brain-page-content">
          <div className="bb2-heading-with-action">
            <div>
              <h2>Business locations</h2>
              <p className="bb2-muted">
                Branches or places your AI can suggest
                to customers.
              </p>
            </div>

            <button
              type="button"
              className="bb2-main-button"
              disabled={readOnly}
              onClick={() => openLocation()}
            >
              <Icon name="Plus" size={16} />
              Add location
            </button>
          </div>

          {errors.locations && (
            <p className="bb2-error">
              {errors.locations}
            </p>
          )}

          {locations.length ? (
            <div className="bb2-knows-grid">
              {locations.map((location) => (
                <article
                  className="bb2-know-card"
                  key={
                    location.id ||
                    location.location_id ||
                    location.name
                  }
                >
                  <strong>{location.name}</strong>
                  <p>{location.address}</p>
                  <small>{location.phone || ''}</small>
                  <p className="bb2-muted">{location.is_primary ? 'Primary · ' : ''}
                    {location.hours_type === 'own_hours' ? 'Own hours' : 'Same as business'}
                    {location.effective_timezone ? ` · ${location.effective_timezone}` : ''}
                  </p>
                  {!readOnly && <div className="bb2-brain-row-actions">
                    <button type="button" onClick={() => openLocation(location)}>Edit</button>
                    <button type="button" disabled={Boolean(saving)}
                      onClick={() => deleteEntity(locationsApi, 'Location', location, setLocations)}>Delete</button>
                  </div>}
                </article>
              ))}
            </div>
          ) : (
            <div className="bb2-empty">
              <Icon name="MapPin" size={26} />
              <strong>No locations yet</strong>
              <p>Add your first business location.</p>

              <button
                type="button"
                className="bb2-main-button"
                disabled={readOnly}
                onClick={() => openLocation()}
              >
                Add first location
              </button>
            </div>
          )}
        </div>
      )}

      {/* KNOWLEDGE */}
      {tab === 'knowledge' && (
        <div className="bb2-brain-page-content">
          <div className="bb2-knowledge-stats">
            {knowledgeTabs.map(([name, icon]) => {
              const countMap = {
                FAQs: overview?.faqs_count,
                Promotions: overview?.promotions_count,
                Documents: overview?.documents_count,
                Website: overview?.website_count,
                'Chat Training':
                  overview?.chat_training_count,
              };

              return (
                <article key={name}>
                  <div>
                    <Icon name={icon} size={15} />
                    {name}
                  </div>

                  <strong>
                    {countMap[name] ?? '—'}
                  </strong>

                  {name === 'Website' &&
                    !overview?.website_connected && (
                      <small>{overview?.website_count == null ? 'Status unavailable' : 'Not connected'}</small>
                    )}
                </article>
              );
            })}
          </div>

          <nav
            className="bb2-knowledge-tabs"
            aria-label="Knowledge categories"
          >
            {knowledgeTabs.map(([name, icon]) => (
              <button
                type="button"
                key={name}
                className={
                  knowledgeSection === name
                    ? 'active'
                    : ''
                }
                onClick={() =>
                  setKnowledgeSection(name)
                }
              >
                <Icon name={icon} size={15} />
                {name}
              </button>
            ))}
          </nav>

          <section className="bb2-section">
            <h2>{knowledgeSection}</h2>
            <p className="bb2-phase1-notice" role="status">
              Knowledge sources are processed by the backend. Only approved, AI-ready versions are usable.
            </p>

            <p className="bb2-muted">
              {knowledgeSection === 'FAQs'
                ? 'Manage FAQs. The backend indexes saved questions and answers for retrieval.'
                : knowledgeSection === 'Promotions'
                  ? 'Manage promotions. Only active, valid and AI-ready offers are available to the assistant.'
                  : knowledgeSection === 'Documents'
                    ? 'Upload private documents. A background worker extracts and indexes text; some files may need review.'
                    : knowledgeSection === 'Website'
                      ? 'Add a public website. Crawling and indexing run on the backend; review any uncertain pages.'
                      : 'Save chat training notes for search and retrieval after processing.'}
            </p>

            <button
              type="button"
              className="bb2-text-link"
              disabled={readOnly || saving === 'applicability'}
              onClick={saveNotApplicable}
            >
              {notApplicable[knowledgeSection]
                ? 'Mark as applicable'
                : 'Not applicable to my business'}
            </button>

            {errors.entries &&
              knowledgeSection !== 'Documents' && (
                <p className="bb2-error">
                  {errors.entries}
                </p>
              )}

            {!notApplicable[knowledgeSection] &&
              knowledgeSection === 'FAQs' && (
                <>
                  <form
                    id="bb2-knowledge-entry-form"
                    className="bb2-knowledge-form"
                    onSubmit={submitKnowledge}
                  >
                    <Field title="Question *">
                      <input
                        className="bb2-control"
                        required
                        minLength={3}
                        maxLength={500}
                        placeholder="What are your opening hours?"
                        value={editor.question}
                        onChange={(event) =>
                          updateEditor(
                            'question',
                            event.target.value
                          )
                        }
                      />
                    {fieldError('knowledge', 'question')}
</Field>

                    <Field title="Answer *">
                      <textarea
                        className="bb2-control"
                        required
                        maxLength={5000}
                        rows={3}
                        value={editor.answer}
                        onChange={(event) =>
                          updateEditor(
                            'answer',
                            event.target.value
                          )
                        }
                      />
                    {fieldError('knowledge', 'answer')}
</Field>

                    <button
                      className="bb2-main-button"
                      disabled={readOnly || saving === 'knowledge'}
                    >
                      <Icon name={editingKnowledgeId ? 'Save' : 'Plus'} size={16} />
                      {editingKnowledgeId ? 'Update FAQ' : 'Save FAQ'}
                    </button>
                  </form>

                  <div className="bb2-knowledge-list">
                    {entries.map((item) => (
                      <div key={item.id || item.question}>
                        <strong>
                          {item.question || item.title}
                        </strong>

                        <p>{item.answer || item.content}</p>
                        {!readOnly && <div className="bb2-brain-row-actions">
                          <button type="button" onClick={() => beginEditKnowledge(item)}>Edit</button>
                          <button type="button" disabled={Boolean(saving)} onClick={() => removeKnowledgeItem(item)}>Delete</button>
                        </div>}
                      </div>
                    ))}

                    {!entries.length && (
                      <p className="bb2-muted">
                        No FAQs yet. Add your first FAQ
                        above.
                      </p>
                    )}
                  </div>

                </>
              )}

            {!notApplicable[knowledgeSection] &&
              knowledgeSection === 'Promotions' && (
                <>
                <form
                  id="bb2-knowledge-entry-form"
                  className="bb2-knowledge-form"
                  onSubmit={submitKnowledge}
                >
                  <p className="bb2-muted">
                    Active promotions can be mentioned
                    when customers ask about pricing
                    or services.
                  </p>

                  <Field title="Title *">
                    <input
                      className="bb2-control"
                      required
                      minLength={2}
                      maxLength={200}
                      value={editor.title}
                      placeholder="e.g. Eid Special, 20% off all services"
                      onChange={(event) =>
                        updateEditor(
                          'title',
                          event.target.value
                        )
                      }
                    />
                  {fieldError('knowledge', 'title')}
</Field>

                  <Field title="Details">
                    <textarea
                      className="bb2-control"
                      rows={3}
                      maxLength={2000}
                      value={editor.content}
                      placeholder="e.g. Book before 30 June to avail…"
                      onChange={(event) =>
                        updateEditor(
                          'content',
                          event.target.value
                        )
                      }
                    />
                  {fieldError('knowledge', knowledgeSection === 'Promotions' ? 'details' : 'training_notes')}
</Field>

                  <Field title="Valid until">
                    <input
                      className="bb2-control"
                      type="date"
                      value={editor.valid_until}
                      onChange={(event) =>
                        updateEditor(
                          'valid_until',
                          event.target.value
                        )
                      }
                    />
                  {fieldError('knowledge', 'valid_until')}
</Field>

                  <label className="bb2-checkbox">
                    <input type="checkbox" checked={Boolean(editor.is_active)} disabled={readOnly}
                      onChange={(event) => updateEditor('is_active', event.target.checked)} />
                    Promotion active
                  </label>
                  <button className="bb2-main-button" disabled={readOnly || saving === 'knowledge'}>
                    <Icon name={editingKnowledgeId ? 'Save' : 'Plus'} size={16} />
                    {editingKnowledgeId ? 'Update promotion' : 'Add promotion'}
                  </button>
                </form>
                <div className="bb2-knowledge-list">
                  {entries.map((item) => (
                    <div key={item.id}>
                      <strong>{item.title}</strong>
                      <p>{item.details || 'No additional details'} · {item.is_currently_valid ? 'Currently valid' : item.is_active ? 'Active' : 'Paused'}
                        {item.valid_until ? ` · Ends ${item.valid_until}` : ''}</p>
                      {!readOnly && <div className="bb2-brain-row-actions">
                        <button type="button" onClick={() => beginEditKnowledge(item)}>Edit</button>
                        <button type="button" onClick={() => changePromotionStatus(item)} disabled={Boolean(saving)}>{item.is_active ? 'Pause' : 'Activate'}</button>
                        <button type="button" onClick={() => removeKnowledgeItem(item)} disabled={Boolean(saving)}>Delete</button>
                      </div>}
                    </div>
                  ))}
                </div>
              </>
              )}

            {!notApplicable[knowledgeSection] &&
              knowledgeSection === 'Documents' && (
                <div className="bb2-form-with-help">
                  <div className="bb2-brain-doc-main">
                    <form
                      className="bb2-knowledge-form"
                      onSubmit={uploadDocument}
                    >
                    <Field title="Title *">
                      <input
                        className="bb2-control"
                        required
                        maxLength={200}
                        value={editor.document_title}
                        onChange={(event) =>
                          updateEditor(
                            'document_title',
                            event.target.value
                          )
                        }
                      />
                    </Field>

                    <Field title="Description">
                      <textarea
                        className="bb2-control"
                        rows={2}
                        maxLength={1000}
                        value={
                          editor.document_description
                        }
                        placeholder="Send this when customers ask for the menu…"
                        onChange={(event) =>
                          updateEditor(
                            'document_description',
                            event.target.value
                          )
                        }
                      />
                    {fieldError('document', 'description')}
</Field>

                    <Field title="File (max 10 MB) *">
                      <input
                        className="bb2-control"
                        type="file"
                        ref={documentInputRef}
                        required={!documentFile}
                        accept=".pdf,.png,.jpg,.jpeg,.webp"
                        onChange={(event) =>
                          setDocumentFile(
                            event.target.files?.[0] ||
                              null
                          )
                        }
                      />
                    {fieldError('document', 'file')}
</Field>

                    <label className="bb2-checkbox">
                      <input
                        type="checkbox"
                        checked={
                          editor.share_on_whatsapp
                        }
                        onChange={(event) =>
                          updateEditor(
                            'share_on_whatsapp',
                            event.target.checked
                          )
                        }
                      />

                      Store WhatsApp sharing permission (does not enable live delivery)
                    </label>

                    <button
                      className="bb2-main-button"
                      disabled={readOnly || saving === 'document'}
                    >
                      <Icon name="Upload" size={16} />
                      Upload document
                    </button>

                    </form>
                    <section className="bb2-brain-document-library" aria-label="Uploaded documents">
                      <div className="bb2-brain-document-toolbar">
                        <strong>Uploaded documents</strong>
                        <button type="button" className="bb2-soft-button"
                          disabled={documentsLoading}
                          onClick={async () => {
                            try {
                              await fetchDocuments();
                              await loadOverview();
                            } catch (error) {
                              showNotice(getError(error), 'error');
                            }
                          }}>
                          <Icon name="RefreshCcw" size={15} />
                          {documentsLoading ? 'Refreshing…' : 'Refresh status'}
                        </button>
                      </div>
                      <small className="bb2-muted">Processing documents update automatically while this tab is open. Needs-review files require your action in What AI Knows.</small>
                      {errors.documents && <p className="bb2-error" role="alert">{errors.documents}</p>}
                      {documents.length === 0 && !documentsLoading && !errors.documents && (
                        <p className="bb2-muted">No documents uploaded yet.</p>
                      )}
                      {documents.map((item) => (
                        <div className="bb2-saved-row bb2-brain-document-row" key={item.id || item.document_id || item.title}>
                          <div className="bb2-brain-document-details">
                            <strong>{item.title || item.file_name}</strong>
                            <small>{item.file_name || ''} · {describeDocumentStatus(item)}</small>
                            {item.source_url && <div className="bb2-crawler-imported">
                              <span className="bb2-crawler-badge"><Icon name="Globe" size={12}/> From your website</span>
                              <SafeSource url={item.source_url}>View original PDF source</SafeSource>
                            </div>}
                            <label className="bb2-checkbox">
                              <input type="checkbox" disabled={readOnly || Boolean(saving)}
                                checked={Boolean(item.allow_whatsapp_share)}
                                onChange={(event) => updateDocumentSharing(item, event.target.checked)} />
                              WhatsApp sharing permission (stored only)
                            </label>
                          </div>
                          <div className="bb2-brain-row-actions">
                            <button type="button" onClick={() => downloadDocument(item.id || item.document_id)}>Download</button>
                            {!item.ai_ready && (['needs_review', 'failed'].includes(item.status) || item.error_code) &&
                              <button type="button" onClick={() => reviewDocumentInExplorer(item)}>Review extraction</button>}
                            {!readOnly && <button type="button" disabled={Boolean(saving)} onClick={() => beginDocumentEdit(item)}>Edit</button>}
                            {!readOnly && <button type="button" disabled={Boolean(saving)} onClick={() => deleteDocument(item)}>Delete</button>}
                          </div>
                        </div>
                      ))}
                    </section>
                    {documentEditingId && <form className="bb2-brain-doc-edit" onSubmit={saveDocumentDetails}>
                    <h3>Edit document details</h3>
                    <Field title="Title *"><input className="bb2-control" required maxLength={200}
                      value={documentEditForm.title} onChange={(e) => setDocumentEditForm((v) => ({ ...v, title: e.target.value }))} />{fieldError('document-details', 'title')}
</Field>
                    <Field title="Description"><textarea className="bb2-control" maxLength={1000} rows={2}
                      value={documentEditForm.description} onChange={(e) => setDocumentEditForm((v) => ({ ...v, description: e.target.value }))} />{fieldError('document-details', 'description')}
</Field>
                    <div className="bb2-brain-row-actions">
                      <button type="submit" className="bb2-main-button" disabled={readOnly || Boolean(saving)}>Save details</button>
                      <button type="button" className="bb2-soft-button" onClick={() => setDocumentEditingId(null)}>Cancel</button>
                    </div>
                    </form>}
                  </div>

                  <InfoCard title="Document processing">
                    Files become available to AI only after extraction, indexing and approval. Review items marked needs_review in What AI Knows.
                  </InfoCard>
                </div>
              )}

            {!notApplicable[knowledgeSection] &&
              knowledgeSection === 'Website' && (
                <>
                <div className="bb2-form-with-help">
                  <form
                    className="bb2-knowledge-form"
                    onSubmit={submitKnowledge}
                  >
                    <p className="bb2-muted">
                      The backend crawls and indexes the website after submission. Check the status before relying on it.
                    </p>

                    <Field title="Website URL *">
                      <input
                        type="url"
                        required
                        className="bb2-control"
                        maxLength={500}
                        placeholder="https://yourbusiness.com"
                        value={editor.website_url}
                        onChange={(event) =>
                          updateEditor(
                            'website_url',
                            event.target.value
                          )
                        }
                      />
                    </Field>

                    <button
                      className="bb2-main-button"
                      disabled={readOnly || saving === 'knowledge'}
                    >
                      <Icon name="Globe" size={16} />
                      Save website URL
                    </button>
                  </form>

                  <div className="bb2-brain-website-details">
                    <div className="bb2-brain-website-status" role="status">
                      <div className="bb2-crawler-section-heading">
                        <strong>Website status: {websiteStatusText(websiteDetails)}</strong>
                        <button type="button" className="bb2-soft-button" disabled={saving === 'website-refresh'}
                          onClick={async () => {
                            setSaving('website-refresh');
                            try { await refreshKnowledgeList(); showNotice('Website status refreshed.'); }
                            catch (error) { showNotice(getError(error),'error'); }
                            finally { setSaving(''); }
                          }}><Icon name="RefreshCcw" size={15}/> Refresh status</button>
                      </div>
                      {isWebsiteProcessing(websiteDetails) && <span className="bb2-crawler-processing"><Icon name="LoaderCircle" size={16}/> Processing; checking every 5 seconds…</span>}
                      {websiteDetails?.url && <small><SafeSource url={websiteDetails.url}>{websiteDetails.url}</SafeSource></small>}
                      {websiteDetails?.url && <div className="bb2-crawler-metrics">
                        <div className="bb2-crawler-stat"><strong>{websiteDetails.pages_crawled ?? 0}</strong><small>Pages crawled</small></div>
                        <div className="bb2-crawler-stat"><strong>{readableDate(websiteDetails.last_crawled_at)}</strong><small>Last crawled</small></div>
                      </div>}
                      {websiteDetails?.status_detail && websiteDetails?.status_detail !== websiteDetails?.status &&
                        <p className="bb2-muted">Status detail: {websiteDetails.status_detail.replaceAll('_',' ')}</p>}
                      {websiteDetails?.error_message && <p className="bb2-crawler-alert" role="alert">{websiteDetails.error_message}</p>}
                      {websiteDetails?.url && !readOnly && (
                        <button type="button" className="bb2-soft-button" disabled={Boolean(saving)} onClick={disconnectWebsite}>Disconnect website</button>
                      )}
                    </div>
                    <InfoCard title="Website processing">
                      The crawler reads up to 25 pages and may import linked PDFs to Documents. The AI uses only approved, AI-ready sources. Dashboard business settings take priority over website data.
                    </InfoCard>
                  </div>
                </div>
                <WebsiteCrawlerDetails website={websiteDetails} refreshVersion={websiteRefreshVersion}
                  notify={showNotice} onReview={reviewWebsiteInExplorer}/>
                </>
              )}

            {!notApplicable[knowledgeSection] &&
              knowledgeSection === 'Chat Training' && (
                <>
                <form
                  id="bb2-knowledge-entry-form"
                  className="bb2-knowledge-form"
                  onSubmit={submitKnowledge}
                >
                  <Field title="Training title *">
                    <input
                      className="bb2-control"
                      required
                      minLength={2}
                      maxLength={255}
                      value={editor.title}
                      onChange={(event) =>
                        updateEditor(
                          'title',
                          event.target.value
                        )
                      }
                    />
                  {fieldError('knowledge', 'title')}
</Field>

                  <Field title="Correct response or training notes *">
                    <textarea
                      className="bb2-control"
                      rows={5}
                      required
                      minLength={3}
                      maxLength={5000}
                      value={editor.content}
                      onChange={(event) =>
                        updateEditor(
                          'content',
                          event.target.value
                        )
                      }
                    />
                  {fieldError('knowledge', knowledgeSection === 'Promotions' ? 'details' : 'training_notes')}
</Field>

                  <button className="bb2-main-button" disabled={readOnly || saving === 'knowledge'}>
                    {editingKnowledgeId ? 'Update training' : 'Save training'}
                  </button>
                </form>
                <div className="bb2-knowledge-list">
                  {entries.map((item) => (
                    <div key={item.id}>
                      <strong>{item.title}</strong>
                      <p>{item.training_notes}</p>
                      {!readOnly && <div className="bb2-brain-row-actions">
                        <button type="button" onClick={() => beginEditKnowledge(item)}>Edit</button>
                        <button type="button" onClick={() => removeKnowledgeItem(item)} disabled={Boolean(saving)}>Delete</button>
                      </div>}
                    </div>
                  ))}
                </div>
                </>
              )}
          </section>
        </div>
      )}

      {/* REQUEST TYPES — Phase 7 / 18E */}

      {/* TEST AI */}

      {tab === 'test-ai' && (

        <div className="bb2-test-area">

          <div className="bb2-test-head">

            <p>
              Test the official Bellbee assistant in a Website Chat sandbox. No real customer action is performed.
            </p>

            <button
              type="button"

              className="bb2-soft-button"

              disabled={
                testSending ||
                !!testOperation ||
                !testSessionMine ||
                !supportedTestChannel(testChannel) ||
                !['active', 'handover'].includes(testSessionStatus)
              }

              onClick={resetTest}
            >
              <Icon
                name="RotateCcw"
                size={15}
              />

              Reset
            </button>

          </div>

          {/* CHANNEL AND SESSION CONTROLS */}

          <div className="bb-commerce-test-controls">

            <div className="bb2-field">
              <strong>Test channel: {testChannelName(testChannel)}</strong>
              <small>{testChannel === 'webchat'
                ? 'Website Chat sandbox for the official Bellbee assistant. No live visitor conversation is created.'
                : 'Historical session only. Select New test to start a Website Chat session.'}</small>
            </div>

            {/* SESSION HISTORY */}

            <label className="bb2-field">

              Past test conversations

              <select
                className="bb2-control"

                value={testSessionId}

                disabled={
                  testSending ||
                  !!testOperation
                }

                onChange={e =>
                  e.target.value

                    ? resumeTestSession(
                        e.target.value
                      )

                    : newTest()
                }
              >
                <option value="">
                  New test
                </option>

                {testSessionId &&

                  !testSessions.some(
                    item =>
                      item.id ===
                        testSessionId
                  ) && (
                    <option value={testSessionId}>

                      Current session ·

                      {' '}

                      {testChannelName(
                        testChannel
                      )}

                    </option>
                  )}

                {testSessions.map(item => (

                  <option
                    key={item.id}

                    value={item.id}
                  >

                    {item.title ||
                      'Untitled test'}

                    {' · '}

                    {testChannelName(
                      item.channel
                    )}

                    {item.status === 'closed'
                      ? ' · Closed'
                      : ''}

                  </option>
                ))}

              </select>

            </label>

            <div className="bb-commerce-actions">

              <button
                type="button"

                className="bb2-soft-button"

                disabled={
                  testSending ||
                  !!testOperation
                }

                onClick={newTest}
              >
                New test
              </button>

              <button
                type="button"

                className="bb2-soft-button"

                disabled={
                  testSending ||
                  !!testOperation ||
                  testSessionsLoading
                }

                onClick={
                  refreshTestSessions
                }
              >
                Refresh sessions
              </button>

              {testSessionId && (

                <button
                  type="button"

                  className="bb2-soft-button"

                  disabled={
                    testSending ||
                    !!testOperation
                  }

                  onClick={() =>
                    resumeTestSession(
                      testSessionId
                    )
                  }
                >
                  Refresh history &amp; images
                </button>

              )}

            </div>

            {testSessionsLoading && (
              <small role="status">
                Loading sessions…
              </small>
            )}

            {testSessionsError && (
              <p
                className="bb2-error"

                role="alert"
              >
                {testSessionsError}
              </p>
            )}

            {/* SERVER PAGINATION */}

            {testSessionsTotal != null && (

              <div className="bb-commerce-actions">

                <button
                  type="button"

                  className="bb2-soft-button"

                  disabled={
                    testSessionPage <= 1 ||
                    testSessionsLoading ||
                    !!testOperation ||
                    testSending
                  }

                  onClick={() =>
                    setTestSessionPage(
                      p => p - 1
                    )
                  }
                >
                  Previous
                </button>

                <small>
                  Page {testSessionPage}

                  {' of '}

                  {Math.max(
                    1,
                    Math.ceil(
                      testSessionsTotal / 20
                    )
                  )}
                </small>

                <button
                  type="button"

                  className="bb2-soft-button"

                  disabled={
                    testSessionPage * 20 >=
                      testSessionsTotal ||

                    testSessionsLoading ||

                    !!testOperation ||

                    testSending
                  }

                  onClick={() =>
                    setTestSessionPage(
                      p => p + 1
                    )
                  }
                >
                  Next
                </button>

              </div>

            )}

            {testOperation === 'history' && (
              <small role="status">
                Loading test history…
              </small>
            )}

          </div>

          {/* DELETE SESSION */}

          {testSessionId && !readOnly && (

            <div className="bb2-brain-session-toolbar">

              <button
                type="button"

                className="bb2-soft-button"

                onClick={deleteTestSession}

                disabled={
                  testSending ||
                  !!testOperation
                }
              >
                <Icon
                  name="Trash2"
                  size={15}
                />

                {testOperation === 'delete'
                  ? 'Deleting…'
                  : 'Delete selected test session'}

              </button>

            </div>

          )}

          {/* READ-ONLY SESSION */}

          {testSessionId &&

            (
              !supportedTestChannel(
                testChannel
              ) ||

              !['active', 'handover']
                .includes(
                  testSessionStatus
                ) ||

              !testSessionMine
            ) && (

              <p className="bb2-phase1-notice">

                This session is read-only.
                Choose New test to send messages.

              </p>
            )}

          {/* EXISTING CHAT PANEL */}

          <ChatPanel

            emptyText="Say hello to start testing your AI."

            messages={testMessages}

            sending={testSending}

            progress={testProgress}

            text={testText}

            setText={setTestText}

            submit={submitTest}

            reset={resetTest}

            showCommerce

            disabled={
              !!testOperation ||

              !supportedTestChannel(
                testChannel
              ) ||

              !['active', 'handover']
                .includes(
                  testSessionStatus
                ) ||

              !testSessionMine
            }
          />

          {!isConfigured(testAiApi) && (

            <p className="bb2-error">

              Test AI endpoint is not configured.

            </p>

          )}

          {/* ANSWER EXPLANATIONS */}

          {!readOnly &&

            testMessages

              .filter(
                item =>
                  item.role === 'assistant' &&
                  item.id &&
                  item.text
              )

              .map(item => (

                <div
                  key={item.id}

                  className="bb2-brain-advanced-card"
                >

                  <div className="bb2-brain-advanced-actions">

                    <strong>

                      Test AI response ·

                      {' '}

                      {item.answer_status ||
                        'Status not reported'}

                    </strong>

                    <button
                      type="button"

                      className="bb2-soft-button"

                      disabled={
                        !!testOperation ||
                        testSending
                      }

                      onClick={() =>
                        explainTestReply(item)
                      }
                    >

                      Why this answer?

                    </button>

                  </div>

                  {item.error_code && (

                    <p className="bb2-muted">

                      Response code:

                      {' '}

                      {item.error_code}

                    </p>

                  )}

                  {testExplanations[item.id] && (

                    <div className="bb2-brain-evidence">

                      <p>

                        Channel:

                        {' '}

                        {testChannelName(
                          testExplanations[item.id]
                            .channel
                        )}

                      </p>

                      <CommerceMessageBlocks

                        blocks={
                          testExplanations[item.id]
                            .blocks
                        }

                        mode="test"

                      />

                      {(testExplanations[item.id]
                        .sources || [])

                        .map((source, i) => (

                          <p key={i}>

                            <strong>

                              {source.label ||
                                source.evidence_id}

                            </strong>

                            {' — '}

                            {source.excerpt_used ||
                              source.current_status ||
                              'Source details unavailable'}

                          </p>

                        ))}

                      {!testExplanations[item.id]
                        .sources?.length && (

                          <p>

                            No cited sources
                            returned for this answer.

                          </p>

                        )}

                    </div>

                  )}

                </div>

              ))}

        </div>

      )}

      {/* ADD STAFF / LOCATION / REQUEST MODAL */}
      {modal && (
        <Modal
          title={
            modal === 'staff'
              ? (editingStaffId ? 'Edit staff member' : 'Add staff member')
              : modal === 'location'
                ? (editingLocationId ? 'Edit location' : 'Add location')
                : 'Add location'
          }
          onClose={saving ? ()=>{} : closeModal}
          error={errors.modal}
          footer={
            <>
              <button
                type="button"
                className="bb2-soft-button"
                onClick={closeModal}
                disabled={Boolean(saving)}
              >
                Cancel
              </button>

              <button
                type="submit"
                form="bb2-brain-modal"
                className="bb2-main-button"
                disabled={readOnly || Boolean(saving)}
              >
                {saving ? 'Saving…' : editingStaffId || editingLocationId ? 'Update' : 'Save'}
              </button>
            </>
          }
        >
          <form
            id="bb2-brain-modal"
            className="bb2-form-grid"
            onSubmit={saveModal}
          >
            {(
              modal === 'staff'
                ? [
                    ['name', 'Name'],
                    ['role', 'Role'],
                    ['phone', 'Phone'],
                  ]
                : [
                    ['name', 'Location name'],
                    ['address', 'Address'],
                    ['phone', 'Phone'],
                    ['notes', 'Notes'],
                  ]
            ).map(([key, title]) => {
              const current =
                modal === 'staff'
                  ? staffForm
                  : locationForm;

              const setCurrent =
                modal === 'staff'
                  ? setStaffForm
                  : setLocationForm;

              return (
                <Field key={key} title={title}>
                  <input
                    className="bb2-control"
                    required={modal === 'staff' ? ['name', 'role'].includes(key) : ['name', 'address'].includes(key)}
                    disabled={readOnly}
                    maxLength={key === 'name' ? (modal === 'staff' ? 100 : 120) : key === 'role' ? 100 : key === 'address' ? 255 : key === 'notes' ? 500 : undefined}
                    aria-invalid={Boolean(formFieldErrors.modal?.[key])}
                    minLength={key === 'address' ? 3 : undefined}
                    value={current[key] || ''}
                    onChange={(event) =>
                      setCurrent((value) => ({
                        ...value,
                        [key]: event.target.value,
                      }))
                    }
                  />
                {fieldError('modal', key)}
                </Field>
              );
            })}

            {modal === 'staff' && <>
              <Field title="Assigned location">
                <SelectField value={staffForm.location_id} disabled={readOnly}
                  choices={[["", "No specific location"], ...locations.map((l) => [l.id, l.name])]}
                  onChange={(value) => setStaffForm((previous) => ({ ...previous, location_id: value }))} />
              </Field>
              <Field title="Working hours">
                <SelectField
                  value={staffForm.hours_mode}
                  disabled={readOnly}
                  choices={[
                    [
                      'business',
                      'Same as business',
                    ],
                    ['own', 'Own hours'],
                  ]}
                  onChange={(value) =>
                    setStaffForm((current) => ({
                      ...current,
                      hours_mode: value,
                    }))
                  }
                />
              </Field>
              <label className="bb2-checkbox">
                <input type="checkbox" checked={staffForm.is_active} disabled={readOnly}
                  onChange={(event) => setStaffForm((old) => ({ ...old, is_active: event.target.checked }))} />
                Active staff member
              </label>
              {staffForm.hours_mode === 'own' && (
                <div className="bb2-field wide">
                  <strong>Custom weekly hours *</strong>
                  <WeeklyHoursEditor rows={staffForm.custom_hours} disabled={readOnly}
                    setRows={(fn) => setStaffForm((old) => ({ ...old, custom_hours: fn(old.custom_hours) }))} />
                </div>
              )}
            </>}
            {modal === 'location' && <>
              <Field title="Location timezone">
                <SelectField value={locationForm.timezone} disabled={readOnly}
                  choices={[["", "Use business timezone"], ...timezones]}
                  onChange={(value) => setLocationForm((old) => ({ ...old, timezone: value }))} />
              </Field>
              <Field title="Location working hours">
                <SelectField value={locationForm.hours_type} disabled={readOnly}
                  choices={[["same_as_business", "Same as business"], ["own_hours", "Own hours (copies business schedule)"]]}
                  onChange={(value) => setLocationForm((old) => ({ ...old, hours_type: value }))} />
              </Field>
              <label className="bb2-checkbox">
                <input type="checkbox" checked={locationForm.is_primary} disabled={readOnly || (editingLocationId && locations.find((l) => l.id === editingLocationId)?.is_primary)}
                  onChange={(event) => setLocationForm((old) => ({ ...old, is_primary: event.target.checked }))} />
                Primary business location
              </label>
              {locationForm.hours_type === 'own_hours' && (
                <div className="bb2-field wide">
                  <strong>Location custom weekly hours *</strong>
                  <WeeklyHoursEditor rows={locationCustomHours} disabled={readOnly}
                    setRows={setLocationCustomHours} />
                  <small className="bb2-muted">Hours are saved for this location after the location record is saved.</small>
                </div>
              )}
            </>}
          </form>
        </Modal>
      )}
    </div>
  );
}