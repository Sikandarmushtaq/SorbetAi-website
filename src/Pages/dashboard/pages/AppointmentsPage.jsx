import {usePermission} from '../../../components/dashboard/campaigns/ReleaseUI';
import './AppointmentsPage.css';
import './AppointmentsReadiness.css';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  Link,
  useSearchParams,
} from 'react-router-dom';

import {
  CalendarDays,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  List,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  UserX,
  X,
} from 'lucide-react';

import {
  appointmentsApi,
} from '../../../services/dashboard/appointments.api.js';

import {
  servicesApi,
} from '../../../services/dashboard/services.api.js';

import {
  staffApi,
} from '../../../services/dashboard/staff.api.js';

import {
  locationsApi,
} from '../../../services/dashboard/locations.api';

import {
  useNotice,
  Modal,
  FormField,
  FieldTextarea,
} from '../../../components/dashboard/common/DashboardUI';

import {
  ConfirmAction,
  DashboardPagination,
} from '../../../components/dashboard/common/DashboardControls';

import {
  loadCatalogue,
  newRequestKey,
  unwrapCommerceRecord,
  versionOf,
} from '../../../services/dashboard/commerceHelpers';

import {
  getDashboardFormErrors,
} from '../../../components/dashboard/common/dashboardFormErrors';

/* ==========================================
   BACKEND CONSTANTS
   ========================================== */

const PAGE_SIZE = 20;

const STATUSES = [
  'All',
  'Pending',
  'Confirmed',
  'Reschedule Requests',
  'Awaiting Customer',
  'Served',
  'No Show',
  'Cancelled',
  'Expired',
];

const DAYS = [
  'SUN',
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
];

const BLANK_FILTERS = {
  search: '',
  status: 'All',
  staff_id: '',
  service_id: '',
  location_id: '',
  date_from: '',
  date_to: '',
};

const BLANK_FORM = {
  customer_name: '',
  phone: '',
  service_id: '',
  staff_id: '',
  location_id: '',
  pricing_option_id: '',
  date: '',
  time: '',
  notes: '',
  intake_answers: {},
};

/* ==========================================
   RESPONSE HELPERS
   ========================================== */

function records(response, key) {
  const value =
    response?.data ?? response;

  if (Array.isArray(value)) {
    return value;
  }

  if (Array.isArray(value?.[key])) {
    return value[key];
  }

  if (Array.isArray(value?.items)) {
    return value.items;
  }

  if (Array.isArray(value?.results)) {
    return value.results;
  }

  throw new Error(
    `Invalid ${key} response.`
  );
}

function bookingId(item) {
  return String(
    item?.id ??
    item?.appointment_id ??
    ''
  );
}

function serviceId(item) {
  return String(
    item?.id ??
    item?.service_id ??
    ''
  );
}

function staffId(item) {
  return String(
    item?.id ??
    item?.staff_id ??
    ''
  );
}

function locationId(item) {
  return String(
    item?.id ??
    item?.location_id ??
    ''
  );
}

function normalizeStatus(value) {
  const text = String(value || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .trim();

  if (
    ['cancelled', 'canceled'].includes(text)
  ) {
    return 'Cancelled';
  }

  if (
    ['served', 'completed', 'complete']
      .includes(text)
  ) {
    return 'Served';
  }

  if (
    ['no show', 'no shows'].includes(text)
  ) {
    return 'No Show';
  }

  if (
    [
      'reschedule requests',
      'reschedule request',
      'reschedule requested',
    ].includes(text)
  ) {
    return 'Reschedule Requests';
  }

  if (
    [
      'awaiting customer',
      'awaiting customer confirmation',
    ].includes(text)
  ) {
    return 'Awaiting Customer';
  }

  return (
    STATUSES.find(
      item => item.toLowerCase() === text
    ) ||
    text.replace(
      /\b\w/g,
      character => character.toUpperCase()
    ) ||
    '—'
  );
}

function statusValue(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function customerName(item) {
  return (
    item?.customer_name ||
    item?.customer?.name ||
    item?.customer?.full_name ||
    'Customer'
  );
}

function customerPhone(item) {
  return (
    item?.phone ||
    item?.customer?.phone ||
    ''
  );
}

function serviceName(item, services) {
  const id = String(
    item?.service_id ??
    item?.service?.id ??
    ''
  );

  const match = services.find(
    service => serviceId(service) === id
  );

  return (
    item?.service_name ||
    item?.service?.name ||
    match?.name ||
    '—'
  );
}

function staffName(item, staff) {
  const id = String(
    item?.staff_id ??
    item?.staff?.id ??
    item?.staff?.staff_id ??
    ''
  );

  const match = staff.find(
    person => staffId(person) === id
  );

  return (
    item?.staff_name ||
    item?.staff?.name ||
    match?.name ||
    match?.full_name ||
    '—'
  );
}

function locationName(item, locations) {
  const id = String(
    item?.location_id ??
    item?.location?.id ??
    ''
  );

  const match = locations.find(
    location => locationId(location) === id
  );

  return (
    item?.location_name ||
    item?.location?.name ||
    match?.name ||
    '—'
  );
}

/* ==========================================
   DATE AND BUSINESS TIMEZONE HELPERS
   ========================================== */

function localDateKey(date) {
  if (
    !(date instanceof Date) ||
    Number.isNaN(date.getTime())
  ) {
    return '';
  }

  return [
    date.getFullYear(),

    String(
      date.getMonth() + 1
    ).padStart(2, '0'),

    String(
      date.getDate()
    ).padStart(2, '0'),
  ].join('-');
}

function businessDateKey(date, timezone) {
  if (
    !(date instanceof Date) ||
    Number.isNaN(date.getTime())
  ) {
    return '';
  }

  if (!timezone) {
    return localDateKey(date);
  }

  try {
    const parts =
      new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);

    const get = type =>
      parts.find(
        part => part.type === type
      )?.value;

    return [
      get('year'),
      get('month'),
      get('day'),
    ].join('-');
  } catch {
    return localDateKey(date);
  }
}

function bookingDate(item) {
  const value =
    item?.start_at ||
    item?.starts_at ||
    item?.scheduled_at ||
    item?.appointment_datetime ||
    item?.date_time ||
    item?.date ||
    item?.appointment_date;

  if (!value) return null;

  const input =
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? `${value}T${
          item.time ||
          item.start_time ||
          '00:00'
        }`
      : value;

  const date = new Date(input);

  return Number.isNaN(date.getTime())
    ? null
    : date;
}

function formatDate(date, timezone) {
  if (!date) return '—';

  const options = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  };

  try {
    return date.toLocaleString(
      undefined,
      {
        ...options,
        ...(timezone
          ? { timeZone: timezone }
          : {}),
      }
    );
  } catch {
    return date.toLocaleString(
      undefined,
      options
    );
  }
}

function formatSlot(value, timezone) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Invalid time';
  }

  const options = {
    hour: 'numeric',
    minute: '2-digit',
  };

  try {
    return date.toLocaleTimeString(
      undefined,
      {
        ...options,
        ...(timezone
          ? { timeZone: timezone }
          : {}),
      }
    );
  } catch {
    return date.toLocaleTimeString(
      undefined,
      options
    );
  }
}

function currentMonth(timezone) {
  const key = businessDateKey(
    new Date(),
    timezone
  );

  const [
    year,
    month,
  ] = key.split('-').map(Number);

  return new Date(
    year,
    month - 1,
    1
  );
}

/* ==========================================
   REUSABLE UI COMPONENTS
   ========================================== */

function Stat({
  icon: Icon,
  tone,
  label,
  value,
}) {
  return (
    <article className="ap-stat">
      <span
        className={
          `ap-stat-icon ap-${tone}`
        }
      >
        <Icon
          size={18}
          strokeWidth={1.8}
        />
      </span>

      <span className="ap-stat-label">
        {label}
      </span>

      <strong>{value}</strong>
    </article>
  );
}

function FieldError({ message }) {
  if (!message) return null;

  return (
    <small
      className="ap-backend-field-error"
      role="alert"
    >
      {message}
    </small>
  );
}

function ChangeRequestLink({ request }) {
  if (!request?.id) return null;

  const label =
    request.kind ===
    'appointment_reschedule'
      ? 'Reschedule requested'
      : 'Cancel requested';

  return (
    <Link
      className="ap-change-request-badge"
      to={
        '/dashboard/change-requests/' +
        encodeURIComponent(request.id)
      }
    >
      <ClipboardList size={13} />
      {label}
    </Link>
  );
}

/* ==========================================
   APPOINTMENTS PAGE
   ========================================== */

export default function AppointmentsPage() {
  const canWrite=usePermission("appointments:write");
  const {
    showNotice,
    Notice,
  } = useNotice();

  const [
    searchParams,
    setSearchParams,
  ] = useSearchParams();

  const selectedAppointmentId =
    searchParams.get(
      'appointment_id'
    ) || '';

  /* MAIN VIEW STATE */

  const [view, setView] =
    useState('List');

  const [filters, setFilters] =
    useState(BLANK_FILTERS);

  const [page, setPage] =
    useState(1);

  const [appointments, setAppointments] =
    useState([]);

  const [serverTotal, setServerTotal] =
    useState(null);

  const [summary, setSummary] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState('');

  const [businessTimezone, setBusinessTimezone] =
    useState('');

  /* CALENDAR STATE */

  const [month, setMonth] =
    useState(() => currentMonth());

  const [calendarRows, setCalendarRows] =
    useState([]);

  const initialTimezoneApplied =
    useRef(false);

  const monthChangedManually =
    useRef(false);

  /* REQUEST CONTROL */

  const requestId = useRef(0);

  const activeController =
    useRef(null);

  /* CATALOGUE OPTIONS */

  const [services, setServices] =
    useState([]);

  const [staff, setStaff] =
    useState([]);

  const [locations, setLocations] =
    useState([]);

  const [optionsLoading, setOptionsLoading] =
    useState(true);

  const [optionsError, setOptionsError] =
    useState('');

  const [optionsReload, setOptionsReload] =
    useState(0);

  /* BOOKING FORM STATE */

  const [formOpen, setFormOpen] =
    useState(false);

  const [form, setForm] =
    useState(BLANK_FORM);

  const [saving, setSaving] =
    useState(false);

  const [editing, setEditing] =
    useState(null);

  const [formError, setFormError] =
    useState('');

  const [fieldErrors, setFieldErrors] =
    useState({});

  const [selectedService, setSelectedService] =
    useState(null);

  const [serviceLoading, setServiceLoading] =
    useState(false);

  const [slots, setSlots] =
    useState([]);

  const [slotsLoading, setSlotsLoading] =
    useState(false);

  const [slotsError, setSlotsError] =
    useState('');

  const [slotTimezone, setSlotTimezone] =
    useState('');

  const [slotsLoadedFor, setSlotsLoadedFor] =
    useState('');

  const [slotReload, setSlotReload] =
    useState(0);

  const requestKey = useRef(null);

  const saveLock = useRef(false);

  /* DETAIL MODAL STATE */

  const [details, setDetails] =
    useState(null);

  const [detailLoading, setDetailLoading] =
    useState(false);

  const [detailStatus, setDetailStatus] =
    useState('');

  const [detailNotes, setDetailNotes] =
    useState('');

  const [detailError, setDetailError] =
    useState('');

  const [detailFields, setDetailFields] =
    useState({});

  const [changingId, setChangingId] =
    useState('');

  const [confirmCancel, setConfirmCancel] =
    useState(false);

  const [detailReload, setDetailReload] =
    useState(0);

  const detailLock = useRef(false);

  /* ==========================================
     FILTER VALUES
     ========================================== */

  const {
    search,
    status,
    staff_id,
    service_id,
    location_id,
    date_from,
    date_to,
  } = filters;

  const filtered = Boolean(
    search.trim() ||
    status !== 'All' ||
    staff_id ||
    service_id ||
    location_id ||
    date_from ||
    date_to
  );

  const invalidDateRange = Boolean(
    date_from &&
    date_to &&
    date_from > date_to
  );

  const updateFilter = (
    key,
    value
  ) => {
    setFilters(current => ({
      ...current,
      [key]: value,
    }));

    setPage(1);
  };

  const clearFilters = () => {
    setFilters({
      ...BLANK_FILTERS,
    });

    setPage(1);
  };

  /* ==========================================
     CALENDAR DATE RANGE
     ========================================== */

  const year = month.getFullYear();

  const monthIndex = month.getMonth();

  const monthStart = localDateKey(
    new Date(
      year,
      monthIndex,
      1
    )
  );

  const monthEnd = localDateKey(
    new Date(
      year,
      monthIndex + 1,
      0
    )
  );

  const monthTitle =
    month.toLocaleDateString(
      'en-GB',
      {
        month: 'long',
        year: 'numeric',
      }
    );

  const today = businessDateKey(
    new Date(),
    businessTimezone
  );

  const calendarFrom =
    view === 'Calendar'
      ? monthStart
      : undefined;

  const calendarTo =
    view === 'Calendar'
      ? monthEnd
      : undefined;

  /* ==========================================
     SERVER LIST / COMPLETE CALENDAR

     No client-side pagination.
     No local filtering of incomplete records.
     ========================================== */

  const loadAppointments = useCallback(
    async (silent = false) => {
      if (
        silent &&
        activeController.current
      ) {
        return;
      }

      activeController.current?.abort();

      const controller =
        new AbortController();

      activeController.current =
        controller;

      const currentRequest =
        ++requestId.current;

      const isCurrent = () =>
        !controller.signal.aborted &&
        requestId.current ===
          currentRequest;

      if (!silent) {
        setLoading(true);
      }

      setLoadError('');

      try {
        if (!appointmentsApi.isConfigured()) {
          throw new Error(
            'Appointments API endpoint is not configured.'
          );
        }

        if (
          view === 'List' &&
          invalidDateRange
        ) {
          throw new Error(
            'The end date must be on or after the start date.'
          );
        }

        let response;

        if (view === 'Calendar') {
          response =
            await appointmentsApi.calendar({
              date_from: calendarFrom,
              date_to: calendarTo,
              signal: controller.signal,
            });
        } else {
          response =
            await appointmentsApi.list({
              search,

              status:
                status === 'All'
                  ? undefined
                  : statusValue(status),

              staff_id:
                staff_id || undefined,

              service_id:
                service_id || undefined,

              location_id:
                location_id || undefined,

              date_from:
                date_from || undefined,

              date_to:
                date_to || undefined,

              page,

              page_size: PAGE_SIZE,

              signal: controller.signal,
            });
        }

        if (!isCurrent()) return;

        if (
          !Array.isArray(response?.items) ||
          !Number.isInteger(response?.total) ||
          response.total < 0
        ) {
          throw new Error(
            'Invalid appointments list response.'
          );
        }

        setSummary(
          response.summary || null
        );

        if (response.summary?.timezone) {
          setBusinessTimezone(
            response.summary.timezone
          );
        }

        setServerTotal(
          response.total
        );

        if (view === 'Calendar') {
          setCalendarRows(
            response.items
          );
        } else {
          const lastPage = Math.max(
            1,

            Math.ceil(
              response.total / PAGE_SIZE
            )
          );

          if (page > lastPage) {
            setAppointments([]);
            setPage(lastPage);
            return;
          }

          setAppointments(
            response.items
          );
        }
      } catch (error) {
        if (!isCurrent()) return;

        setLoadError(
          error.message ||
            'Unable to load appointments.'
        );

        setAppointments([]);
        setCalendarRows([]);
        setServerTotal(null);
        setSummary(null);
      } finally {
        if (
          activeController.current ===
          controller
        ) {
          activeController.current =
            null;
        }

        if (isCurrent()) {
          setLoading(false);
        }
      }
    },
    [
      view,
      search,
      status,
      staff_id,
      service_id,
      location_id,
      date_from,
      date_to,
      page,
      calendarFrom,
      calendarTo,
      invalidDateRange,
    ]
  );

  /* SEARCH DEBOUNCE / AUTO REFRESH */

  useEffect(() => {
    setLoading(true);

    const timer = window.setTimeout(
      () => {
        loadAppointments();
      },
      300
    );

    const interval = window.setInterval(
      () => {
        if (
          document.visibilityState ===
          'visible'
        ) {
          loadAppointments(true);
        }
      },
      30000
    );

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);

      requestId.current += 1;

      activeController.current?.abort();

      activeController.current = null;
    };
  }, [loadAppointments]);

  /* ALIGN INITIAL CALENDAR MONTH WITH
     THE BUSINESS TIMEZONE */

  useEffect(() => {
    if (
      businessTimezone &&
      !initialTimezoneApplied.current
    ) {
      initialTimezoneApplied.current =
        true;

      if (!monthChangedManually.current) {
        setMonth(
          currentMonth(
            businessTimezone
          )
        );
      }
    }
  }, [businessTimezone]);

  /* ==========================================
     LOAD SERVICE / STAFF / LOCATION OPTIONS
     ========================================== */

  useEffect(() => {
    let active = true;

    setOptionsLoading(true);
    setOptionsError('');

    const loadOptions = async () => {
      const results =
        await Promise.allSettled([
          loadCatalogue(servicesApi),

          staffApi.request(),

          locationsApi.request(),
        ]);

      if (!active) return;

      const errors = [];

      const names = [
        'services',
        'staff',
        'locations',
      ];

      const setters = [
        setServices,
        setStaff,
        setLocations,
      ];

      results.forEach(
        (result, index) => {
          if (
            result.status ===
            'fulfilled'
          ) {
            try {
              setters[index](
                records(
                  result.value,
                  names[index]
                )
              );
            } catch (error) {
              setters[index]([]);

              errors.push(
                error.message
              );
            }
          } else {
            setters[index]([]);

            errors.push(
              result.reason?.message ||
              `Unable to load ${
                names[index]
              }.`
            );
          }
        }
      );

      setOptionsError(
        errors.join(' · ')
      );

      setOptionsLoading(false);
    };

    loadOptions();

    return () => {
      active = false;
    };
  }, [optionsReload]);

  /* Only bookable active services may
     be selected for a new appointment. */

  const bookableServices = useMemo(
    () =>
      services.filter(
        service =>
          service.is_active === true &&
          service.is_bookable === true
      ),
    [services]
  );

  /* ==========================================
     AUTHORITATIVE BACKEND STATISTICS
     ========================================== */

  const totals = {
    today:
      summary?.today_appointments ??
      '—',

    pending:
      summary?.pending_appointments ??
      summary?.pending_count ??
      '—',

    served:
      summary?.served_count ??
      summary?.served_appointments ??
      '—',

    noShow:
      summary?.no_show_count ??
      summary?.no_show_appointments ??
      '—',
  };

  /* ==========================================
     OPEN / CLOSE BOOKING FORM
     ========================================== */

  const openNew = () => {
    setEditing(null);

    setForm({
      ...BLANK_FORM,
      intake_answers: {},
    });

    setSelectedService(null);
    setSlots([]);
    setSlotsLoadedFor('');
    setFormError('');
    setFieldErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    if (saveLock.current) return;

    setFormOpen(false);
  };

  useEffect(() => {
    if (!formOpen) {
      return undefined;
    }

    const onKeyDown = event => {
      if (
        event.key === 'Escape' &&
        !saveLock.current
      ) {
        setFormOpen(false);
      }
    };

    window.addEventListener(
      'keydown',
      onKeyDown
    );

    return () =>
      window.removeEventListener(
        'keydown',
        onKeyDown
      );
  }, [formOpen]);

  /* ==========================================
     DEPENDENT FORM FIELDS
     ========================================== */

  const updateForm = (
    field,
    value
  ) => {
    if (saveLock.current) return;

    setForm(previous => ({
      ...previous,

      [field]: value,

      ...(
        [
          'service_id',
          'staff_id',
          'date',
          'location_id',
          'pricing_option_id',
        ].includes(field)
          ? { time: '' }
          : {}
      ),

      ...(
        field === 'service_id'
          ? {
              staff_id: '',
              pricing_option_id: '',
              intake_answers: {},
            }
          : {}
      ),
    }));

    setFieldErrors(previous => ({
      ...previous,
      [field]: '',
    }));

    setFormError('');
  };

  /* ==========================================
     SERVICE DETAIL
     ========================================== */

  useEffect(() => {
    const controller =
      new AbortController();

    let active = true;

    setSelectedService(null);
    setServiceLoading(false);

    if (
      !formOpen ||
      !form.service_id
    ) {
      return () =>
        controller.abort();
    }

    setServiceLoading(true);

    servicesApi
      .request({
        id: form.service_id,

        signal:
          controller.signal,
      })

      .then(response => {
        if (!active) return;

        const service =
          unwrapCommerceRecord(
            response,
            'service'
          );

        if (
          serviceId(service) !==
          String(form.service_id)
        ) {
          throw new Error(
            'The backend returned a different service.'
          );
        }

        setSelectedService(
          service
        );
      })

      .catch(error => {
        if (
          active &&
          !controller.signal.aborted
        ) {
          setFormError(
            error.message ||
              'Service details could not be loaded.'
          );
        }
      })

      .finally(() => {
        if (active) {
          setServiceLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    formOpen,
    form.service_id,
  ]);

  const selectedServiceMatches =
    Boolean(selectedService) &&
    serviceId(selectedService) ===
      String(form.service_id);

  const packages =
    Array.isArray(
      selectedService?.pricing_options
    )
      ? selectedService.pricing_options
      : [];

  const requiresPackage =
    selectedService?.pricing_type ===
    'packages';

  const hasValidPackage =
    !requiresPackage ||
    packages.some(
      option =>
        String(
          option.id ??
          option.pricing_option_id ??
          ''
        ) ===
        String(form.pricing_option_id) &&
        Boolean(form.pricing_option_id)
    );

  /* ==========================================
     AVAILABILITY

     Every request is tied to its exact
     service, date, staff and location.
     ========================================== */

  const availabilityKey =
    JSON.stringify([
      form.service_id,
      form.date,
      form.staff_id,
      form.location_id,
      form.pricing_option_id,
    ]);

  useEffect(() => {
    const controller =
      new AbortController();

    let active = true;

    setSlots([]);
    setSlotsLoadedFor('');
    setSlotsLoading(false);
    setSlotsError('');
    setSlotTimezone('');

    if (
      !formOpen ||
      !selectedServiceMatches ||
      !hasValidPackage ||
      !form.date
    ) {
      return () =>
        controller.abort();
    }

    setSlotsLoading(true);

    appointmentsApi
      .availability({
        service_id:
          form.service_id,

        date:
          form.date,

        staff_id:
          form.staff_id || undefined,

        location_id:
          form.location_id || undefined,

        pricing_option_id:
          form.pricing_option_id || undefined,

        signal:
          controller.signal,
      })

      .then(response => {
        if (!active) return;

        if (
          !Array.isArray(
            response?.slots
          )
        ) {
          throw new Error(
            'Invalid availability response.'
          );
        }

        const available =
          response.slots.filter(
            slot =>
              slot.available === true &&
              slot.start_at &&
              !Number.isNaN(
                new Date(
                  slot.start_at
                ).getTime()
              )
          );

        setSlots(available);

        setSlotTimezone(
          response.timezone ||
          ''
        );

        setSlotsLoadedFor(
          availabilityKey
        );

        setForm(previous => {
          if (
            JSON.stringify([
              previous.service_id,
              previous.date,
              previous.staff_id,
              previous.location_id,
              previous.pricing_option_id,
            ]) !== availabilityKey
          ) {
            return previous;
          }

          return {
            ...previous,

            time: available.some(
              slot =>
                slot.start_at ===
                previous.time
            )
              ? previous.time
              : '',
          };
        });
      })

      .catch(error => {
        if (
          active &&
          !controller.signal.aborted
        ) {
          setSlotsError(
            error.message ||
              'Unable to check availability.'
          );
        }
      })

      .finally(() => {
        if (active) {
          setSlotsLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    formOpen,
    selectedServiceMatches,
    hasValidPackage,
    form.service_id,
    form.date,
    form.staff_id,
    form.location_id,
    form.pricing_option_id,
    availabilityKey,
    slotReload,
  ]);

  const slotsAreCurrent =
    slotsLoadedFor ===
    availabilityKey;

  const validSelectedSlot =
    slotsAreCurrent &&
    slots.some(
      slot =>
        slot.start_at === form.time
    );

  /* ==========================================
     CREATE / RESCHEDULE APPOINTMENT
     ========================================== */

  const saveAppointment = async event => {
    event.preventDefault();

    if (saveLock.current) return;

    setFormError('');
    setFieldErrors({});

    const errors = {};

    if (!form.customer_name.trim()) {
      errors.customer_name =
        'Customer name is required.';
    }

    if (!form.phone.trim()) {
      errors.phone =
        'Phone number is required.';
    }

    if (
      !form.service_id ||
      !selectedServiceMatches
    ) {
      errors.service_id =
        'Select a valid service.';
    }

    if (
      !editing &&
      selectedServiceMatches &&
      (
        selectedService.is_active !== true ||
        selectedService.is_bookable !== true
      )
    ) {
      errors.service_id =
        'This service is not available for booking.';
    }

    if (!hasValidPackage) {
      errors.pricing_option_id =
        'Select a valid pricing package.';
    }

    if (!form.date) {
      errors.date =
        'Select an appointment date.';
    }

    if (
      slotsLoading ||
      !validSelectedSlot
    ) {
      errors.time =
        'Select a currently available time slot.';
    }

    if (Object.keys(errors).length) {
      setFieldErrors(errors);

      showNotice(
        'Please correct the booking form.',
        'error'
      );

      return;
    }

    saveLock.current = true;

    setSaving(true);

    try {
      if (editing) {
        await appointmentsApi.update(
          bookingId(editing),
          {
            expected_version:
              versionOf(editing),

            start_at:
              form.time,

            staff_id:
              form.staff_id || null,

            notes:
              form.notes.trim(),
          }
        );
      } else {
        const body = {
          customer_name:
            form.customer_name.trim(),

          phone:
            form.phone.trim(),

          service_id:
            form.service_id,

          staff_id:
            form.staff_id || null,

          location_id:
            form.location_id || null,

          pricing_option_id:
            form.pricing_option_id || null,

          start_at:
            form.time,

          notes:
            form.notes.trim(),

          intake_answers:
            form.intake_answers,
        };

        const signature =
          JSON.stringify(body);

        if (
          requestKey.current?.signature !==
          signature
        ) {
          requestKey.current = {
            signature,

            key:
              newRequestKey(),
          };
        }

        await appointmentsApi.create({
          ...body,

          idempotency_key:
            requestKey.current.key,
        });
      }

      requestKey.current = null;

      setFormOpen(false);
      setForm(BLANK_FORM);
      setEditing(null);
      setFormError('');
      setFieldErrors({});

      showNotice(
        editing
          ? 'Appointment rescheduled.'
          : 'Appointment booked successfully.',

        'success'
      );

      await loadAppointments();
    } catch (error) {
      const parsed =
        getDashboardFormErrors(
          error,
          {
            start_at: 'time',
          }
        );

      setFieldErrors(
        parsed.fields
      );

      let message =
        parsed.summary;

      if (
        error.code ===
        'APPOINTMENT_409_SLOT'
      ) {
        message =
          'This time slot is no longer available. Please select another slot.';

        setForm(previous => ({
          ...previous,
          time: '',
        }));

        setSlots([]);
        setSlotsLoadedFor('');

        setSlotReload(
          value => value + 1
        );
      }

      if (
        error.code ===
        'RESOURCE_409_STALE'
      ) {
        message =
          'This appointment has changed. Close the form and reopen its latest details before rescheduling.';
      }

      setFormError(message);

      showNotice(
        message,
        'error'
      );
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  /* ==========================================
     APPOINTMENT DETAIL / DEEP LINK
     ========================================== */

  const openDetails = item => {
    const id = bookingId(item);

    if (!id) return;

    setSearchParams(
      previous => {
        const next =
          new URLSearchParams(previous);

        next.set(
          'appointment_id',
          id
        );

        return next;
      },
      {
        replace: true,
      }
    );
  };

  const closeDetails = () => {
    if (detailLock.current) return;

    setSearchParams(
      previous => {
        const next =
          new URLSearchParams(previous);

        next.delete(
          'appointment_id'
        );

        return next;
      },
      {
        replace: true,
      }
    );

    setDetails(null);
    setConfirmCancel(false);
    setDetailError('');
    setDetailFields({});
  };

  useEffect(() => {
    const controller =
      new AbortController();

    let active = true;

    setDetails(null);
    setDetailError('');
    setDetailFields({});
    setConfirmCancel(false);
    setDetailLoading(false);

    if (!selectedAppointmentId) {
      return () =>
        controller.abort();
    }

    setDetailLoading(true);

    appointmentsApi
      .get(
        selectedAppointmentId,
        controller.signal
      )

      .then(response => {
        if (!active) return;

        const data =
          unwrapCommerceRecord(
            response,
            'appointment'
          );

        if (
          bookingId(data) !==
          selectedAppointmentId
        ) {
          throw new Error(
            'The backend returned a different appointment.'
          );
        }

        const allowed =
          response?.allowed_transitions ??
          data.allowed_transitions ??
          [];

        setDetails({
          ...data,
          allowed_transitions:
            Array.isArray(allowed)
              ? allowed
              : [],
        });

        setDetailStatus(
          statusValue(
            normalizeStatus(data.status)
          )
        );

        setDetailNotes(
          data.notes ?? ''
        );
      })

      .catch(error => {
        if (
          active &&
          !controller.signal.aborted
        ) {
          setDetailError(
            error.message ||
              'Unable to load appointment details.'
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
      controller.abort();
    };
  }, [
    selectedAppointmentId,
    detailReload,
  ]);

  /* ==========================================
     SAVE APPOINTMENT DETAILS
     ========================================== */

  const saveDetail = async () => {
    if (
      !details ||
      detailLock.current
    ) {
      return;
    }

    detailLock.current = true;

    setChangingId(
      bookingId(details)
    );

    setDetailError('');
    setDetailFields({});

    try {
      const body = {
        expected_version:
          versionOf(details),

        notes:
          detailNotes,
      };

      const currentStatus =
        statusValue(
          normalizeStatus(
            details.status
          )
        );

      if (
        detailStatus !==
        currentStatus
      ) {
        if (
          !details.allowed_transitions
            .includes(detailStatus)
        ) {
          throw new Error(
            'This status change is not allowed.'
          );
        }

        body.status = detailStatus;
      }

      await appointmentsApi.update(
        bookingId(details),
        body
      );

      showNotice(
        'Appointment updated.',
        'success'
      );

      detailLock.current = false;

      closeDetails();

      await loadAppointments();
    } catch (error) {
      const parsed =
        getDashboardFormErrors(
          error
        );

      setDetailFields(
        parsed.fields
      );

      setDetailError(
        parsed.summary
      );

      showNotice(
        parsed.summary,
        'error'
      );

      if (
        error.code ===
          'RESOURCE_409_STALE' ||
        error.code ===
          'APPOINTMENT_409_TRANSITION'
      ) {
        setConfirmCancel(false);

        setDetailReload(
          value => value + 1
        );

        loadAppointments();
      }
    } finally {
      detailLock.current = false;

      setChangingId('');
    }
  };

  /* ==========================================
     RESCHEDULE EXISTING APPOINTMENT
     ========================================== */

  const openReschedule = () => {
    if (
      !details ||
      detailLock.current
    ) {
      return;
    }

    const originalDate =
      bookingDate(details);

    setEditing(details);

    setForm({
      ...BLANK_FORM,

      customer_name:
        customerName(details),

      phone:
        customerPhone(details),

      service_id:
        String(
          details.service_id ??
          details.service?.id ??
          ''
        ),

      staff_id:
        String(
          details.staff_id ??
          details.staff?.id ??
          ''
        ),

      location_id:
        String(
          details.location_id ??
          details.location?.id ??
          ''
        ),

      pricing_option_id:
        String(
          details.pricing_option_id ??
          ''
        ),

      date:
        businessDateKey(
          originalDate,

          details.timezone ||
          businessTimezone
        ),

      /*
       * Current appointment is displayed
       * separately. A new slot must be
       * selected from backend availability.
       */

      time: '',

      notes:
        details.notes || '',

      intake_answers:
        details.intake_answers || {},
    });

    closeDetails();

    setFormError('');
    setFieldErrors({});
    setSlots([]);
    setSlotsLoadedFor('');
    setSelectedService(null);
    setFormOpen(true);
  };

  /* ==========================================
     CALENDAR DATA GROUPING

     Dates are grouped using the business
     timezone instead of browser timezone.
     ========================================== */

  const firstWeekday =
    new Date(
      year,
      monthIndex,
      1
    ).getDay();

  const monthDays =
    new Date(
      year,
      monthIndex + 1,
      0
    ).getDate();

  const cellsCount =
    Math.ceil(
      (
        firstWeekday +
        monthDays
      ) / 7
    ) * 7;

  const cells = Array.from(
    {
      length: cellsCount,
    },
    (_, index) => {
      const day =
        index -
        firstWeekday +
        1;

      return (
        day >= 1 &&
        day <= monthDays
      )
        ? day
        : null;
    }
  );

  const appointmentsByDay =
    useMemo(() => {
      const days = new Map();

      calendarRows.forEach(item => {
        const key =
          businessDateKey(
            bookingDate(item),
            businessTimezone
          );

        if (!key) return;

        if (!days.has(key)) {
          days.set(key, []);
        }

        days.get(key).push(item);
      });

      return days;
    }, [
      calendarRows,
      businessTimezone,
    ]);

  const changeMonth = offset => {
    monthChangedManually.current =
      true;

    setMonth(previous =>
      new Date(
        previous.getFullYear(),
        previous.getMonth() + offset,
        1
      )
    );
  };

  const openCalendarDate = day => {
    const key = localDateKey(
      new Date(
        year,
        monthIndex,
        day
      )
    );

    setFilters({
      ...BLANK_FILTERS,

      date_from: key,
      date_to: key,
    });

    setPage(1);
    setView('List');
  };

  /* ==========================================
     SELECTABLE FORM OPTIONS
     ========================================== */

  const allowedStaffIds =
    selectedService?.assigned_staff_ids;

  const availableStaff =
    staff.filter(person => {
      if (
        !Array.isArray(allowedStaffIds) ||
        !allowedStaffIds.length
      ) {
        return true;
      }

      return allowedStaffIds
        .map(String)
        .includes(
          staffId(person)
        );
    });

  const serviceOptionExists =
    bookableServices.some(
      service =>
        serviceId(service) ===
        String(form.service_id)
    );

  const staffOptionExists =
    availableStaff.some(
      person =>
        staffId(person) ===
        String(form.staff_id)
    );

  const locationOptionExists =
    locations.some(
      location =>
        locationId(location) ===
        String(form.location_id)
    );

  const currentDetail =
    details &&
    bookingId(details) ===
      selectedAppointmentId
      ? details
      : null;

  const terminalStatus =
    currentDetail &&
    [
      'served',
      'no_show',
      'cancelled',
      'expired',
    ].includes(
      statusValue(
        normalizeStatus(
          currentDetail.status
        )
      )
    );

  /* ==========================================
     PAGE RENDER
     ========================================== */

  return (
    <div className="ap-page">

      {/* PAGE HEADER */}

      <header className="ap-header">
        <div>
          <h1>Appointments</h1>

          <p>
            Manage your daily bookings
            and schedule.
          </p>
        </div>

        <div className="ap-header-actions">

          <div
            className="ap-view-switch"
            role="group"
            aria-label="Appointment view"
          >
            <button
              type="button"

              className={
                view === 'List'
                  ? 'active'
                  : ''
              }

              aria-pressed={
                view === 'List'
              }

              onClick={() =>
                setView('List')
              }
            >
              <List size={15} />
              List
            </button>

            <button
              type="button"

              className={
                view === 'Calendar'
                  ? 'active'
                  : ''
              }

              aria-pressed={
                view === 'Calendar'
              }

              onClick={() =>
                setView('Calendar')
              }
            >
              <CalendarDays size={15} />
              Calendar
            </button>
          </div>

          <button
            type="button"
            className="ap-outline"
            disabled={loading}
            onClick={() =>
              loadAppointments()
            }
          >
            <RefreshCw size={15} />
            Refresh
          </button>

          {canWrite && <button
            type="button"
            className="ap-primary"
            onClick={openNew}
          >
            <Plus size={16} />
            New Booking
          </button>}

        </div>
      </header>

      {Notice}

      {/* BACKEND ERRORS */}

      {loadError && (
        <div
          className="ap-error"
          role="alert"
        >
          {loadError}

          <button
            type="button"
            onClick={() =>
              loadAppointments()
            }
          >
            Retry
          </button>
        </div>
      )}

      {optionsError && (
        <div
          className="ap-error"
          role="alert"
        >
          {optionsError}

          <button
            type="button"
            onClick={() =>
              setOptionsReload(
                value => value + 1
              )
            }
          >
            Reload options
          </button>
        </div>
      )}

      {/* AUTHORITATIVE STATISTICS */}

      <section
        className="ap-stats"
        aria-label="Appointment statistics"
      >
        <Stat
          icon={CalendarDays}
          tone="coral"
          label="TODAY'S TOTAL"
          value={
            loading
              ? '—'
              : totals.today
          }
        />

        <Stat
          icon={Clock3}
          tone="yellow"
          label="PENDING"
          value={
            loading
              ? '—'
              : totals.pending
          }
        />

        <Stat
          icon={CalendarCheck2}
          tone="green"
          label="SERVED"
          value={
            loading
              ? '—'
              : totals.served
          }
        />

        <Stat
          icon={UserX}
          tone="red"
          label="NO SHOW"
          value={
            loading
              ? '—'
              : totals.noShow
          }
        />
      </section>

      {businessTimezone && (
        <p className="ap-timezone-note">
          <Clock3 size={14} />

          Business timezone:
          {' '}
          {businessTimezone}
        </p>
      )}

      {/* CHANGE REQUESTS SUMMARY */}

      {!loading &&
        !loadError &&
        summary?.change_requests_pending != null && (
          <Link
            className="ap-change-request-summary"
            to="/dashboard/change-requests"
          >
            <ClipboardList size={22} />

            <div>
              <strong>
                Appointment change requests
              </strong>

              <small>
                Review cancellation and
                rescheduling requests
                submitted by customers.
              </small>
            </div>

            <span>
              {
                summary
                  .change_requests_pending
              }
              {' '}pending
            </span>
          </Link>
        )}

      {/* ====================================
          LIST VIEW
          ==================================== */}

      {view === 'List' ? (
        <section className="ap-list-panel">

          {/* STATUS TABS */}

          <div
            className="ap-status-tabs"
            role="tablist"
            aria-label="Appointment status"
          >
            {STATUSES.map(item => (
              <button
                type="button"
                role="tab"
                key={item}

                aria-selected={
                  status === item
                }

                className={
                  status === item
                    ? 'active'
                    : ''
                }

                onClick={() =>
                  updateFilter(
                    'status',
                    item
                  )
                }
              >
                {item}
              </button>
            ))}
          </div>

          {/* SEARCH */}

          <div className="ap-readiness-filters">

            <label className="ap-search">
              <Search size={16} />

              <input
                type="search"
                aria-label="Search appointments"
                placeholder="Search customer, phone, reference or service..."
                value={search}
                onChange={event =>
                  updateFilter(
                    'search',
                    event.target.value
                  )
                }
              />
            </label>

            {/* SERVER-SIDE FILTERS */}

            <div className="ap-server-filter-grid">

              <label className="ap-field">
                Staff

                <select
                  value={staff_id}
                  disabled={optionsLoading}

                  onChange={event =>
                    updateFilter(
                      'staff_id',
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All staff
                  </option>

                  {staff.map(person => (
                    <option
                      key={staffId(person)}
                      value={staffId(person)}
                    >
                      {person.name ||
                        person.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="ap-field">
                Service

                <select
                  value={service_id}
                  disabled={optionsLoading}

                  onChange={event =>
                    updateFilter(
                      'service_id',
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All services
                  </option>

                  {services.map(service => (
                    <option
                      key={serviceId(service)}
                      value={serviceId(service)}
                    >
                      {service.name ||
                        service.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="ap-field">
                Location

                <select
                  value={location_id}
                  disabled={optionsLoading}

                  onChange={event =>
                    updateFilter(
                      'location_id',
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All locations
                  </option>

                  {locations.map(location => (
                    <option
                      key={locationId(location)}
                      value={locationId(location)}
                    >
                      {location.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="ap-field">
                From date

                <input
                  type="date"
                  value={date_from}
                  max={
                    date_to ||
                    undefined
                  }

                  onChange={event =>
                    updateFilter(
                      'date_from',
                      event.target.value
                    )
                  }
                />
              </label>

              <label className="ap-field">
                To date

                <input
                  type="date"
                  value={date_to}
                  min={
                    date_from ||
                    undefined
                  }

                  onChange={event =>
                    updateFilter(
                      'date_to',
                      event.target.value
                    )
                  }
                />
              </label>

              {filtered && (
                <button
                  type="button"
                  className="ap-outline"
                  onClick={clearFilters}
                >
                  <X size={14} />
                  Reset filters
                </button>
              )}

            </div>
          </div>

          {/* FILTER RESULT COUNT */}

          {!loading &&
            !loadError &&
            serverTotal != null && (
              <p className="ap-result-count">
                {serverTotal}
                {' '}matching appointments
              </p>
            )}

          {/* APPOINTMENTS TABLE */}

          <div className="ap-table-scroll">
            <table className="ap-table">
              <thead>
                <tr>
                  <th>CUSTOMER</th>
                  <th>SERVICE</th>
                  <th>STAFF</th>
                  <th>DATE / TIME</th>
                  <th>STATUS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>

              <tbody>

                {loading ? (
                  <tr>
                    <td colSpan="6">
                      <div className="ap-empty">
                        <CalendarDays size={24} />

                        <strong>
                          Loading appointments...
                        </strong>
                      </div>
                    </td>
                  </tr>
                ) : loadError ? (
                  <tr>
                    <td colSpan="6">
                      <div className="ap-empty">
                        <SearchX size={24} />

                        <strong>
                          Unable to load bookings
                        </strong>

                        <button
                          type="button"
                          className="ap-outline"
                          onClick={() =>
                            loadAppointments()
                          }
                        >
                          Retry
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : appointments.length === 0 ? (
                  <tr>
                    <td colSpan="6">
                      <div className="ap-empty">

                        {filtered ? (
                          <SearchX size={26} />
                        ) : (
                          <CalendarDays size={26} />
                        )}

                        <strong>
                          {filtered
                            ? 'No matches'
                            : 'No appointments yet'}
                        </strong>

                        <p>
                          {filtered
                            ? 'No appointments match these filters.'
                            : 'Bookings made by your AI or team will appear here.'}
                        </p>

                        <button
                          type="button"

                          className={
                            filtered
                              ? 'ap-outline'
                              : 'ap-primary'
                          }

                          onClick={
                            filtered
                              ? clearFilters
                              : openNew
                          }
                        >
                          {filtered
                            ? 'Clear filters'
                            : 'New appointment'}
                        </button>

                      </div>
                    </td>
                  </tr>
                ) : (
                  appointments.map(item => {
                    const id =
                      bookingId(item);

                    const currentStatus =
                      normalizeStatus(
                        item.status
                      );

                    return (
                      <tr key={id}>

                        {/* CUSTOMER */}

                        <td>
                          <strong className="ap-cell-name">
                            {customerName(item)}
                          </strong>

                          {customerPhone(item) && (
                            <small className="ap-cell-sub">
                              {customerPhone(item)}
                            </small>
                          )}

                          {item.reference && (
                            <small className="ap-reference">
                              {item.reference}
                            </small>
                          )}
                        </td>

                        {/* SERVICE AND LOCATION */}

                        <td>
                          {serviceName(
                            item,
                            services
                          )}

                          {locationName(
                            item,
                            locations
                          ) !== '—' && (
                            <small className="ap-cell-sub">
                              {locationName(
                                item,
                                locations
                              )}
                            </small>
                          )}
                        </td>

                        {/* STAFF */}

                        <td>
                          {staffName(
                            item,
                            staff
                          )}
                        </td>

                        {/* BUSINESS TIMEZONE */}

                        <td>
                          {formatDate(
                            bookingDate(item),

                            businessTimezone
                          )}
                        </td>

                        {/* STATUS + CHANGE REQUEST */}

                        <td>
                          <div className="ap-readiness-status">

                            <span
                              className={
                                'ap-status-badge ap-badge-' +
                                statusValue(
                                  currentStatus
                                )
                              }
                            >
                              {currentStatus}
                            </span>

                            <ChangeRequestLink
                              request={
                                item.pending_change_request
                              }
                            />

                          </div>
                        </td>

                        {/* ACTIONS */}

                        <td>
                          <button
                            type="button"
                            className="ap-action-select"
                            disabled={!id}
                            onClick={() =>
                              openDetails(item)
                            }
                          >
                            View / Update
                          </button>
                        </td>

                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* SERVER PAGINATION */}

          {!loadError &&
            serverTotal != null && (
              <DashboardPagination
                page={page}

                total={serverTotal}

                pageSize={PAGE_SIZE}

                disabled={loading}

                onChange={setPage}
              />
            )}

        </section>
      ) : (

        /* ====================================
           CALENDAR VIEW
           ==================================== */

        <section className="ap-calendar-panel">

          <div className="ap-calendar-toolbar">

            <strong>
              {monthTitle}
            </strong>

            <div className="ap-calendar-controls">

              <button
                type="button"
                aria-label="Previous month"
                onClick={() =>
                  changeMonth(-1)
                }
              >
                <ChevronLeft size={17} />
              </button>

              <button
                type="button"
                onClick={() => {
                  monthChangedManually.current =
                    true;

                  setMonth(
                    currentMonth(
                      businessTimezone
                    )
                  );
                }}
              >
                Today
              </button>

              <button
                type="button"
                aria-label="Next month"
                onClick={() =>
                  changeMonth(1)
                }
              >
                <ChevronRight size={17} />
              </button>

            </div>
          </div>

          <div className="ap-calendar-readiness-note">

            {businessTimezone && (
              <span>
                {businessTimezone}
              </span>
            )}

            {!loading &&
              !loadError &&
              serverTotal != null && (
                <strong>
                  {serverTotal}
                  {' '}appointments this month
                </strong>
              )}

            <small>
              Calendar displays all bookings
              for the selected month.
              List filters apply only to
              List view.
            </small>

          </div>

          {loading ? (
            <p
              className="ap-calendar-note"
              role="status"
            >
              Loading complete monthly bookings...
            </p>
          ) : loadError ? (
            <div className="ap-empty">
              <CalendarDays size={25} />

              <strong>
                Calendar unavailable
              </strong>

              <button
                type="button"
                className="ap-outline"
                onClick={() =>
                  loadAppointments()
                }
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="ap-calendar-grid">

              {DAYS.map(day => (
                <div
                  key={day}
                  className="ap-calendar-weekday"
                >
                  {day}
                </div>
              ))}

              {cells.map((day, index) => {
                if (day === null) {
                  return (
                    <div
                      key={`empty-${index}`}
                      className="ap-calendar-day ap-calendar-blank"
                      aria-hidden="true"
                    />
                  );
                }

                const key =
                  localDateKey(
                    new Date(
                      year,
                      monthIndex,
                      day
                    )
                  );

                const bookings =
                  appointmentsByDay.get(key) ||
                  [];

                return (
                  <button
                    type="button"
                    key={key}

                    className={
                      `ap-calendar-day ${
                        key === today
                          ? 'is-today'
                          : ''
                      }`
                    }

                    aria-label={
                      `${day} ${monthTitle}, ` +
                      `${bookings.length} appointments`
                    }

                    onClick={() =>
                      openCalendarDate(day)
                    }
                  >
                    <span className="ap-calendar-number">
                      {day}
                    </span>

                    {bookings
                      .slice(0, 2)
                      .map(booking => (
                        <span
                          className="ap-calendar-event"
                          key={bookingId(booking)}
                        >
                          {customerName(booking)}
                        </span>
                      ))}

                    {bookings.length > 2 && (
                      <span className="ap-calendar-more">
                        +{bookings.length - 2}
                        {' '}more
                      </span>
                    )}

                  </button>
                );
              })}

            </div>
          )}

        </section>
      )}

      {/* ====================================
          APPOINTMENT DETAIL MODAL
          ==================================== */}

      {selectedAppointmentId && (
        <Modal
          title={
            currentDetail?.reference
              ? `Appointment ${currentDetail.reference}`
              : 'Appointment details'
          }

          error={detailError}

          onClose={closeDetails}

          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={Boolean(changingId)}
                onClick={closeDetails}
              >
                Close
              </button>

              {canWrite && currentDetail &&
                !terminalStatus && (
                  <button
                    type="button"
                    className="dp-secondary-button"
                    disabled={Boolean(changingId)}
                    onClick={openReschedule}
                  >
                    Reschedule
                  </button>
                )}

              {canWrite && currentDetail && (
                <button
                  type="button"
                  className="dp-primary-button"

                  disabled={
                    Boolean(changingId) ||
                    detailLoading
                  }

                  onClick={() =>
                    detailStatus === 'cancelled' &&
                    statusValue(
                      normalizeStatus(
                        currentDetail.status
                      )
                    ) !== 'cancelled'
                      ? setConfirmCancel(true)
                      : saveDetail()
                  }
                >
                  {changingId
                    ? 'Saving...'
                    : 'Save changes'}
                </button>
              )}
            </>
          }
        >
          {detailLoading ? (
            <p role="status">
              Loading appointment details...
            </p>
          ) : currentDetail ? (
            <>

              <div className="ap-detail-information">

                <div>
                  <small>Reference</small>

                  <strong>
                    {currentDetail.reference ||
                      '—'}
                  </strong>
                </div>

                <div>
                  <small>Customer</small>

                  <strong>
                    {customerName(
                      currentDetail
                    )}
                  </strong>
                </div>

                <div>
                  <small>Phone number</small>

                  <strong>
                    {customerPhone(
                      currentDetail
                    ) || '—'}
                  </strong>
                </div>

                <div>
                  <small>Service</small>

                  <strong>
                    {serviceName(
                      currentDetail,
                      services
                    )}
                  </strong>
                </div>

                <div>
                  <small>Staff member</small>

                  <strong>
                    {staffName(
                      currentDetail,
                      staff
                    )}
                  </strong>
                </div>

                <div>
                  <small>Location</small>

                  <strong>
                    {locationName(
                      currentDetail,
                      locations
                    )}
                  </strong>
                </div>

                <div className="ap-detail-full">
                  <small>Appointment time</small>

                  <strong>
                    {formatDate(
                      bookingDate(
                        currentDetail
                      ),

                      businessTimezone
                    )}
                  </strong>
                </div>

              </div>

              {currentDetail.pending_change_request?.id && (
                <div className="ap-detail-request-panel">

                  <strong>
                    Customer change request
                  </strong>

                  <ChangeRequestLink
                    request={
                      currentDetail
                        .pending_change_request
                    }
                  />

                  {currentDetail
                    .pending_change_request
                    .requested_start_at && (
                      <p>
                        Requested time:
                        {' '}

                        {formatDate(
                          new Date(
                            currentDetail
                              .pending_change_request
                              .requested_start_at
                          ),

                          businessTimezone
                        )}
                      </p>
                    )}

                  <small>
                    Open the Change Requests
                    inbox to approve or reject
                    the customer's request.
                  </small>

                </div>
              )}

              {currentDetail.conversation_id && (
                <Link
                  className="dp-secondary-button"
                  to={
                    '/dashboard/chats?conversation_id=' +
                    encodeURIComponent(
                      currentDetail
                        .conversation_id
                    )
                  }
                >
                  Open linked conversation
                </Link>
              )}

              <FormField
                label="Notes"
                error={detailFields.notes}
              >
                <FieldTextarea
                  value={detailNotes}
                  disabled={Boolean(changingId)}

                  onChange={event => {
                    setDetailNotes(
                      event.target.value
                    );

                    setDetailFields(
                      previous => ({
                        ...previous,
                        notes: '',
                      })
                    );

                    setDetailError('');
                  }}
                />
              </FormField>

              <FormField
                label="Status"
                error={detailFields.status}
              >
                <select
                  className="ap-detail-status-select"
                  value={detailStatus}
                  disabled={Boolean(changingId)}

                  onChange={event => {
                    setDetailStatus(
                      event.target.value
                    );

                    setDetailFields(
                      previous => ({
                        ...previous,
                        status: '',
                      })
                    );

                    setDetailError('');
                  }}
                >
                  {[
                    ...new Set([
                      statusValue(
                        normalizeStatus(
                          currentDetail.status
                        )
                      ),

                      ...currentDetail
                        .allowed_transitions
                        .filter(
                          value =>
                            typeof value ===
                            'string'
                        ),
                    ]),
                  ].map(value => (
                    <option
                      key={value}
                      value={value}
                    >
                      {normalizeStatus(value)}
                    </option>
                  ))}
                </select>
              </FormField>

            </>
          ) : (
            <button
              type="button"
              className="dp-secondary-button"
              onClick={() =>
                setDetailReload(
                  value => value + 1
                )
              }
            >
              Retry
            </button>
          )}

        </Modal>
      )}

      {/* ====================================
          CANCELLATION CONFIRMATION
          ==================================== */}

      {confirmCancel &&
        currentDetail && (
          <ConfirmAction
            title="Cancel appointment?"

            description="The appointment will be cancelled and its reserved slot released according to backend rules."

            busy={
              Boolean(changingId)
            }

            error={detailError}

            onClose={() =>
              setConfirmCancel(false)
            }

            onConfirm={saveDetail}
          />
        )}

      {/* ====================================
          CREATE / RESCHEDULE BOOKING MODAL
          ==================================== */}

      {formOpen && (
        <div
          className="ap-modal-backdrop"
          role="presentation"

          onMouseDown={event => {
            if (
              event.target ===
              event.currentTarget
            ) {
              closeForm();
            }
          }}
        >
          <section
            className="ap-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ap-booking-title"
          >
            <header className="ap-modal-header">

              <h2 id="ap-booking-title">
                {editing
                  ? 'Reschedule Appointment'
                  : 'New Appointment'}
              </h2>

              <button
                type="button"
                aria-label="Close"
                onClick={closeForm}
                disabled={saving}
              >
                <X size={19} />
              </button>

            </header>

            <form
              id="ap-booking-form"
              onSubmit={saveAppointment}
              noValidate
            >

              {formError && (
                <p
                  className="dp-field-error"
                  role="alert"
                >
                  {formError}
                </p>
              )}

              {editing && (
                <div className="ap-current-booking">

                  <Clock3 size={19} />

                  <div>
                    <small>
                      Current appointment
                    </small>

                    <strong>
                      {formatDate(
                        bookingDate(editing),

                        editing.timezone ||
                        businessTimezone
                      )}
                    </strong>

                    <p>
                      Select a new available
                      time to reschedule.
                    </p>
                  </div>

                </div>
              )}

              <div className="ap-modal-fields">

                {/* CUSTOMER NAME */}

                <label className="ap-field">
                  Customer Name <b>*</b>

                  <input
                    autoFocus={!editing}
                    type="text"
                    required
                    maxLength={150}
                    value={form.customer_name}
                    disabled={saving || Boolean(editing)}

                    aria-invalid={
                      Boolean(
                        fieldErrors.customer_name
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'customer_name',
                        event.target.value
                      )
                    }
                  />

                  <FieldError
                    message={
                      fieldErrors.customer_name
                    }
                  />
                </label>

                {/* PHONE */}

                <label className="ap-field">
                  Phone <b>*</b>

                  <input
                    type="tel"
                    required
                    maxLength={32}
                    placeholder="Phone number"
                    value={form.phone}
                    disabled={saving || Boolean(editing)}

                    aria-invalid={
                      Boolean(
                        fieldErrors.phone
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'phone',
                        event.target.value
                      )
                    }
                  />

                  <FieldError
                    message={
                      fieldErrors.phone
                    }
                  />
                </label>

                {/* SERVICE */}

                <label className="ap-field">
                  Service <b>*</b>

                  <select
                    required
                    value={form.service_id}

                    disabled={
                      saving ||
                      Boolean(editing) ||
                      optionsLoading
                    }

                    aria-invalid={
                      Boolean(
                        fieldErrors.service_id
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'service_id',
                        event.target.value
                      )
                    }
                  >
                    <option value="">
                      {optionsLoading
                        ? 'Loading services...'
                        : 'Select service...'}
                    </option>

                    {editing &&
                      form.service_id &&
                      !serviceOptionExists && (
                        <option
                          value={form.service_id}
                        >
                          {selectedService?.name ||
                            serviceName(
                              editing,
                              services
                            )}
                        </option>
                      )}

                    {bookableServices.map(service => (
                      <option
                        key={serviceId(service)}
                        value={serviceId(service)}
                      >
                        {service.name ||
                          service.title}
                      </option>
                    ))}

                  </select>

                  {serviceLoading && (
                    <small>
                      Loading service details...
                    </small>
                  )}

                  <FieldError
                    message={
                      fieldErrors.service_id
                    }
                  />
                </label>

                {/* STAFF */}

                <label className="ap-field">
                  Staff

                  <select
                    value={form.staff_id}

                    disabled={
                      saving ||
                      serviceLoading ||
                      optionsLoading
                    }

                    aria-invalid={
                      Boolean(
                        fieldErrors.staff_id
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'staff_id',
                        event.target.value
                      )
                    }
                  >
                    <option value="">
                      Any staff
                    </option>

                    {editing &&
                      form.staff_id &&
                      !staffOptionExists && (
                        <option
                          value={form.staff_id}
                          disabled
                        >
                          {staffName(
                            editing,
                            staff
                          )}
                          {' '}(current)
                        </option>
                      )}

                    {availableStaff.map(person => (
                      <option
                        key={staffId(person)}
                        value={staffId(person)}
                      >
                        {person.name ||
                          person.full_name}
                      </option>
                    ))}

                  </select>

                  <FieldError
                    message={
                      fieldErrors.staff_id
                    }
                  />
                </label>

                {/* LOCATION */}

                <label className="ap-field">
                  Location

                  <select
                    value={form.location_id}

                    disabled={
                      saving ||
                      Boolean(editing) ||
                      optionsLoading
                    }

                    aria-invalid={
                      Boolean(
                        fieldErrors.location_id
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'location_id',
                        event.target.value
                      )
                    }
                  >
                    <option value="">
                      Default location
                    </option>

                    {editing &&
                      form.location_id &&
                      !locationOptionExists && (
                        <option
                          value={form.location_id}
                        >
                          {locationName(
                            editing,
                            locations
                          )}
                        </option>
                      )}

                    {locations.map(location => (
                      <option
                        key={locationId(location)}
                        value={locationId(location)}
                      >
                        {location.name}
                      </option>
                    ))}

                  </select>

                  <FieldError
                    message={
                      fieldErrors.location_id
                    }
                  />
                </label>

                {/* PRICING PACKAGE */}

                {(requiresPackage ||
                  packages.length > 0) && (
                    <label className="ap-field">

                      Pricing package

                      {requiresPackage && (
                        <b>*</b>
                      )}

                      <select
                        value={
                          form.pricing_option_id
                        }

                        disabled={
                          saving ||
                          Boolean(editing)
                        }

                        required={
                          requiresPackage
                        }

                        aria-invalid={
                          Boolean(
                            fieldErrors
                              .pricing_option_id
                          )
                        }

                        onChange={event =>
                          updateForm(
                            'pricing_option_id',
                            event.target.value
                          )
                        }
                      >
                        <option value="">
                          Select package
                        </option>

                        {packages
                          .filter(
                            option =>
                              option.id ??
                              option.pricing_option_id
                          )

                          .map(option => {
                            const id =
                              option.id ??
                              option.pricing_option_id;

                            return (
                              <option
                                key={id}
                                value={id}
                              >
                                {option.name}
                              </option>
                            );
                          })}

                      </select>

                      <FieldError
                        message={
                          fieldErrors
                            .pricing_option_id
                        }
                      />

                    </label>
                  )}

                {/* SERVICE INTAKE FIELDS */}

                {!editing &&
                  Array.isArray(
                    selectedService?.intake_fields
                  ) &&

                  selectedService
                    .intake_fields

                    .filter(
                      field =>
                        typeof field ===
                        'string'
                    )

                    .map(field => (
                      <label
                        className="ap-field"
                        key={field}
                      >
                        {field}

                        <input
                          disabled={saving}

                          value={
                            form.intake_answers[
                              field
                            ] || ''
                          }

                          onChange={event =>
                            updateForm(
                              'intake_answers',
                              {
                                ...form
                                  .intake_answers,

                                [field]:
                                  event.target.value,
                              }
                            )
                          }
                        />

                        <FieldError
                          message={
                            fieldErrors[
                              `intake_answers.${field}`
                            ]
                          }
                        />
                      </label>
                    ))}

                {/* DATE */}

                <label className="ap-field">
                  Date <b>*</b>

                  <input
                    type="date"
                    required
                    value={form.date}
                    disabled={saving}

                    aria-invalid={
                      Boolean(
                        fieldErrors.date
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'date',
                        event.target.value
                      )
                    }
                  />

                  <FieldError
                    message={
                      fieldErrors.date
                    }
                  />
                </label>

                {/* LIVE AVAILABILITY */}

                <label className="ap-field">
                  Time <b>*</b>

                  <select
                    required
                    value={form.time}

                    disabled={
                      saving ||
                      slotsLoading ||
                      !slotsAreCurrent ||
                      slots.length === 0
                    }

                    aria-invalid={
                      Boolean(
                        fieldErrors.time
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'time',
                        event.target.value
                      )
                    }
                  >
                    <option value="">
                      {slotsLoading
                        ? 'Checking availability...'
                        : 'Select available time'}
                    </option>

                    {slotsAreCurrent &&
                      slots.map(slot => (
                        <option
                          key={slot.start_at}
                          value={slot.start_at}
                        >
                          {formatSlot(
                            slot.start_at,

                            slotTimezone ||
                            businessTimezone
                          )}
                        </option>
                      ))}

                  </select>

                  {slotTimezone && (
                    <small>
                      Timezone:
                      {' '}
                      {slotTimezone}
                    </small>
                  )}

                  <FieldError
                    message={
                      fieldErrors.time
                    }
                  />

                  {slotsError && (
                    <>
                      <FieldError
                        message={slotsError}
                      />

                      <button
                        type="button"
                        className="ap-outline"
                        disabled={saving}

                        onClick={() =>
                          setSlotReload(
                            value => value + 1
                          )
                        }
                      >
                        Retry availability
                      </button>
                    </>
                  )}

                  {!slotsLoading &&
                    !slotsError &&
                    slotsAreCurrent &&
                    !slots.length && (
                      <small className="ap-no-slots">
                        No available slots.
                        Try another date
                        or staff member.
                      </small>
                    )}

                </label>

                {/* NOTES */}

                <label className="ap-field ap-field-full">
                  Notes

                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={form.notes}
                    disabled={saving}

                    aria-invalid={
                      Boolean(
                        fieldErrors.notes
                      )
                    }

                    onChange={event =>
                      updateForm(
                        'notes',
                        event.target.value
                      )
                    }
                  />

                  <FieldError
                    message={
                      fieldErrors.notes
                    }
                  />
                </label>

                {/* GENERAL INTAKE ERROR */}

                {fieldErrors.intake_answers && (
                  <div className="ap-field-full">
                    <FieldError
                      message={
                        fieldErrors.intake_answers
                      }
                    />
                  </div>
                )}

              </div>

              {/* MODAL ACTIONS */}

              <div className="ap-modal-footer">

                <button
                  type="button"
                  className="ap-cancel"
                  onClick={closeForm}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="ap-primary"

                  disabled={
                    saving ||
                    serviceLoading ||
                    slotsLoading ||
                    !selectedServiceMatches ||
                    !validSelectedSlot ||
                    !hasValidPackage
                  }
                >
                  {saving
                    ? 'Saving...'
                    : editing
                      ? 'Reschedule'
                      : 'Book'}
                </button>

              </div>

              {!editing &&
                !optionsLoading &&
                bookableServices.length === 0 && (
                  <p className="ap-modal-hint">

                    An active, bookable service
                    must be configured before
                    creating an appointment.

                    {' '}

                    <Link to="/dashboard/services">
                      Manage services
                    </Link>

                  </p>
                )}

            </form>
          </section>
        </div>
      )}

    </div>
  );
}