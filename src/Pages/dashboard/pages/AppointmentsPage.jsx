
import './AppointmentsPage.css';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  CalendarDays,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  List,
  Plus,
  Search,
  SearchX,
  UserX,
  X,
} from 'lucide-react';

import { appointmentsApi } from '../../../services/dashboard/appointments.api.js';
import { servicesApi } from '../../../services/dashboard/services.api.js';
import { staffApi } from '../../../services/dashboard/staff.api.js';

import { useNotice, Modal, FormField, FieldTextarea } from '../../../components/dashboard/common/DashboardUI';
import { ConfirmAction, DashboardPagination } from '../../../components/dashboard/common/DashboardControls';
import { loadCatalogue, newRequestKey, unwrapCommerceRecord, versionOf } from '../../../services/dashboard/commerceHelpers';
import { locationsApi } from '../../../services/dashboard/locations.api';
import { getDashboardFormErrors } from '../../../components/dashboard/common/dashboardFormErrors';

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

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const BLANK_FORM = {
  customer_name: '',
  phone: '',
  service_id: '',
  staff_id: '',
  date: '',
  time: '',
  notes: '', location_id: '', pricing_option_id: '', intake_answers: {},
};

/* =========================================
   API RESPONSE HELPERS
========================================= */

function records(response, key) {
  const value = response?.data ?? response;

  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.[key])) return value[key];
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.results)) return value.results;

  return [];
}

function normalizeStatus(value) {
  const text = String(value || 'pending')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .trim();

  if (['canceled', 'cancelled'].includes(text)) {
    return 'Cancelled';
  }

  if (['completed', 'complete', 'served'].includes(text)) {
    return 'Served';
  }

  if (['no show', 'no shows'].includes(text)) {
    return 'No Show';
  }

  if (
    [
      'reschedule request',
      'reschedule requested',
      'reschedule requests',
    ].includes(text)
  ) {
    return 'Reschedule Requests';
  }

  if (
    ['awaiting customer', 'awaiting customer confirmation'].includes(
      text
    )
  ) {
    return 'Awaiting Customer';
  }

  return (
    STATUSES.find((status) => status.toLowerCase() === text) ||
    text.replace(/\b\w/g, (character) => character.toUpperCase())
  );
}

function localDateKey(date) {
  if (
    !(date instanceof Date) ||
    Number.isNaN(date.getTime())
  ) {
    return '';
  }

  return (
    `${date.getFullYear()}-` +
    `${String(date.getMonth() + 1).padStart(2, '0')}-` +
    `${String(date.getDate()).padStart(2, '0')}`
  );
}

function bookingDate(item) {
  const input =
    item.start_at ||
    item.starts_at ||
    item.scheduled_at ||
    item.appointment_datetime ||
    item.date_time ||
    item.date ||
    item.appointment_date;

  if (!input) return null;

  let value = input;

  if (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    value = `${value}T${item.time || item.start_time || '00:00'}`;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

function bookingId(item) {
  return item.id ?? item.appointment_id;
}

function customerName(item) {
  return (
    item.customer_name ||
    item.customer?.name ||
    item.customer?.full_name ||
    'Customer'
  );
}

function bookingStaffId(item) {
  return String(
    item.staff_id ??
      item.staff?.id ??
      item.staff?.staff_id ??
      ''
  );
}

function staffName(item, staff) {
  const match = staff.find(
    (person) =>
      String(person.id ?? person.staff_id) ===
      bookingStaffId(item)
  );

  return (
    item.staff_name ||
    item.staff?.name ||
    match?.name ||
    match?.full_name ||
    'Any staff'
  );
}

function serviceName(item, services) {
  const id = item.service_id ?? item.service?.id;

  const match = services.find(
    (service) =>
      String(service.id ?? service.service_id) === String(id)
  );

  return (
    item.service_name ||
    item.service?.name ||
    match?.name ||
    '—'
  );
}

function statusValue(label) {
  return label.toLowerCase().replace(/\s+/g, '_');
}

/* =========================================
   APPOINTMENT STAT CARD
========================================= */

function Stat({ icon: Icon, tone, label, value }) {
  return (
    <article className="ap-stat">
      <span className={`ap-stat-icon ap-${tone}`}>
        <Icon size={18} strokeWidth={1.8} />
      </span>

      <span className="ap-stat-label">{label}</span>

      <strong>{value}</strong>
    </article>
  );
}

/* =========================================
   MAIN APPOINTMENTS PAGE
========================================= */

export default function AppointmentsPage() {
  const [view, setView] = useState('List');
  const [tab, setTab] = useState('All');

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [staffFilter, setStaffFilter] = useState('');

  const [appointments, setAppointments] = useState([]);
  const [services, setServices] = useState([]);
  const [staff, setStaff] = useState([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [changingId, setChangingId] = useState('');

  const [form, setForm] = useState(BLANK_FORM);
  const [locations, setLocations] = useState([]);
  const [selectedService, setSelectedService] = useState(null);
  const [slots, setSlots] = useState([]);
  const [timezone, setTimezone] = useState('');
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [editing, setEditing] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailStatus, setDetailStatus] = useState('');
  const [detailNotes, setDetailNotes] = useState('');
  const [detailError, setDetailError] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [page, setPage] = useState(1);
  const [serverTotal, setServerTotal] = useState(null);
  const [summary, setSummary] = useState(null);
  const requestKey = useRef(null);

  const [month, setMonth] = useState(
    () =>
      new Date(
        new Date().getFullYear(),
        new Date().getMonth(),
        1
      )
  );

  const requestId = useRef(0);

  const { showNotice, Notice } = useNotice();

  /* =======================================
     LOAD APPOINTMENTS FROM BACKEND
  ======================================= */

  const loadAppointments = useCallback(
    async (silent = false) => {
      const currentRequest = ++requestId.current;

      if (!appointmentsApi.isConfigured()) {
        setLoadError(
          'Appointments API endpoint is not configured.'
        );
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);

      try {
        const response = await appointmentsApi.request();

        if (requestId.current !== currentRequest) return;

        setAppointments(records(response, 'appointments'));
        setServerTotal(response?.total ?? null); setSummary(response?.summary ?? null);
        setLoadError('');
      } catch (error) {
        if (requestId.current !== currentRequest) return;

        setLoadError(
          error.message || 'Unable to load appointments.'
        );

        if (!silent) setAppointments([]);
      } finally {
        if (requestId.current === currentRequest) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    loadAppointments();

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadAppointments(true);
      }
    }, 30000);

    return () => {
      window.clearInterval(interval);
      requestId.current += 1;
    };
  }, [loadAppointments]);

  /* =======================================
     LOAD SERVICES AND STAFF
  ======================================= */

  useEffect(() => {
    let active = true;

    const loadOptions = async () => {
      const [servicesResult, staffResult, locationsResult] =
        await Promise.allSettled([
          servicesApi.isConfigured()
            ? loadCatalogue(servicesApi, {is_active:true,is_bookable:true})
            : Promise.resolve([]),

          staffApi.isConfigured()
            ? staffApi.request()
            : Promise.resolve([]),
          locationsApi.request(),
        ]);

      if (!active) return;

      if (servicesResult.status === 'fulfilled') {
        setServices(
          records(servicesResult.value, 'services')
        );
      }

      if (staffResult.status === 'fulfilled') {
        setStaff(records(staffResult.value, 'staff'));
      }
      if (locationsResult.status === 'fulfilled') setLocations(records(locationsResult.value,'locations'));
      else showNotice('Locations could not be loaded.', 'error');
    };

    loadOptions();

    return () => {
      active = false;
    };
  }, [showNotice]);

  /* =======================================
     MODAL KEYBOARD HANDLING
  ======================================= */

  useEffect(() => {
    if (!formOpen) return undefined;

    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) {
        setFormOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [formOpen, saving]);

  /* =======================================
     SEARCH / STATUS / STAFF FILTERS
  ======================================= */

  const visible = useMemo(
    () =>
      appointments.filter((item) => {
        const date = bookingDate(item);

        const query = `
          ${customerName(item)}
          ${item.phone || item.customer?.phone || ''}
          ${serviceName(item, services)}
        `.toLowerCase();

        return (
          (tab === 'All' ||
            normalizeStatus(item.status) === tab) &&
          (!search.trim() ||
            query.includes(search.trim().toLowerCase())) &&
          (!dateFilter ||
            localDateKey(date) === dateFilter) &&
          (!staffFilter ||
            bookingStaffId(item) === staffFilter)
        );
      }),
    [
      appointments,
      dateFilter,
      search,
      services,
      staffFilter,
      tab,
    ]
  );

  /* =======================================
     STATISTICS
  ======================================= */

  useEffect(()=>setPage(1),[search,tab,dateFilter,staffFilter]);
  useEffect(()=>setPage(current=>Math.min(current,Math.max(1,Math.ceil(visible.length/20)))),[visible.length]);
  const today = localDateKey(new Date());

  const totals = useMemo(
    () => ({
      today: appointments.filter(
        (item) =>
          localDateKey(bookingDate(item)) === today
      ).length,

      pending: appointments.filter(
        (item) =>
          normalizeStatus(item.status) === 'Pending'
      ).length,

      served: appointments.filter(
        (item) =>
          normalizeStatus(item.status) === 'Served'
      ).length,

      noShow: appointments.filter(
        (item) =>
          normalizeStatus(item.status) === 'No Show'
      ).length,
    }),
    [appointments, today]
  );

  /* =======================================
     CLEAR FILTERS
  ======================================= */

  const clearFilters = () => {
    setTab('All');
    setSearch('');
    setDateFilter('');
    setStaffFilter('');
  };

  /* =======================================
     NEW APPOINTMENT FORM
  ======================================= */

  const openNew = () => { setEditing(null); setForm(BLANK_FORM); setFormError(''); setFieldErrors({}); setFormOpen(true); };
  const updateForm = (field, value) => {
    setForm(previous => ({...previous, [field]:value,
      ...(['service_id','staff_id','date','location_id','pricing_option_id'].includes(field) ? {time:''} : {}),
      ...(field === 'service_id' ? {staff_id:'',pricing_option_id:'',intake_answers:{}} : {})
    }));
    setFieldErrors(previous=>({...previous,[field]:''})); setFormError('');
  };

  useEffect(() => {
    let active = true;
    setSelectedService(null);
    if (!formOpen || !form.service_id) return undefined;
    servicesApi.request({id:form.service_id}).then(response=>{
      if(active) setSelectedService(unwrapCommerceRecord(response,'service'));
    }).catch(error=>{if(active) setFormError(error.message);});
    return ()=>{active=false;};
  }, [formOpen,form.service_id]);

  useEffect(() => {
    let active = true;
    setSlots([]);setSlotsError('');setSlotsLoading(false);
    if (!formOpen || !form.service_id || !form.date) return undefined;
    setSlotsLoading(true);
    appointmentsApi.request({action:'availability', query:{service_id:form.service_id,date:form.date,staff_id:form.staff_id || undefined,location_id:form.location_id || undefined,pricing_option_id:form.pricing_option_id || undefined}}).then(data=>{
      if(!active) return;
      if(!Array.isArray(data?.slots)) throw new Error('Invalid availability response.');
      setSlots(data.slots.filter(slot=>slot.available === true));setTimezone(data.timezone || '');
    }).catch(error=>{if(active) setSlotsError(error.message);}).finally(()=>{if(active)setSlotsLoading(false);});
    return ()=>{active=false;};
  }, [formOpen,form.service_id,form.date,form.staff_id,form.location_id,form.pricing_option_id]);

  const saveAppointment = async (event) => {
    event.preventDefault();
    if (saving) return;
    setFormError('');setFieldErrors({});
    if (!selectedService || String(selectedService.id ?? selectedService.service_id) !== String(form.service_id)) {setFormError('Wait for service details to load.');return;}
    if (slotsLoading || !slots.some(slot=>slot.start_at === form.time)) {setFormError('Choose an available time slot.');return;}
    setSaving(true);
    try {
      const body = editing ? {expected_version:versionOf(editing), start_at:form.time, staff_id:form.staff_id || null, notes:form.notes.trim()} : {
        customer_name:form.customer_name.trim(),phone:form.phone.trim(),service_id:form.service_id,staff_id:form.staff_id || null,location_id:form.location_id || null,pricing_option_id:form.pricing_option_id || null,start_at:form.time,notes:form.notes.trim(),intake_answers:form.intake_answers,
      };
      if(!editing) {
        const signature=JSON.stringify(body);
        if(requestKey.current?.signature !== signature) requestKey.current={signature,key:newRequestKey()};
        body.idempotency_key=requestKey.current.key;
      }
      await appointmentsApi.request({method:editing?'PATCH':'POST',id:editing ? bookingId(editing) : undefined,body});
      requestKey.current=null;setFormOpen(false);setForm(BLANK_FORM);setEditing(null);
      showNotice(editing?'Appointment rescheduled.':'Appointment booked successfully.','success');await loadAppointments();
    } catch(error) {
      const parsed=getDashboardFormErrors(error,{start_at:'time'});setFormError(parsed.summary);setFieldErrors(parsed.fields);
      showNotice(error.message || 'Unable to save appointment.','error');
    } finally {setSaving(false);}
  };

  const openDetails = async item => {
    try {
      const response=await appointmentsApi.request({id:bookingId(item)});
      const data=unwrapCommerceRecord(response,'appointment');
      setDetails({...data,allowed_transitions:response.allowed_transitions ?? data.allowed_transitions ?? []});setDetailStatus(statusValue(normalizeStatus(data.status)));setDetailNotes(data.notes ?? '');setDetailError('');
    } catch(error) {showNotice(error.message,'error');}
  };
  const saveDetail = async () => {
    if(!details || changingId) return;
    setChangingId(String(bookingId(details)));setDetailError('');
    try {
      const body={expected_version:versionOf(details),notes:detailNotes};
      if(detailStatus !== statusValue(normalizeStatus(details.status))) body.status=detailStatus;
      await appointmentsApi.request({method:'PATCH',id:bookingId(details),body});
      setConfirmCancel(false);setDetails(null);showNotice('Appointment updated.','success');await loadAppointments();
    } catch(error) {setDetailError(error.message);showNotice(error.message,'error');}
    finally{setChangingId('');}
  };
  const openReschedule = () => {
    setEditing(details);setForm({...BLANK_FORM,customer_name:customerName(details),phone:details.phone || '',service_id:details.service_id || '',staff_id:details.staff_id || '',location_id:details.location_id || '',pricing_option_id:details.pricing_option_id || '',notes:details.notes || '',intake_answers:details.intake_answers || {}});
    setDetails(null);setFormError('');setFieldErrors({});setFormOpen(true);
  };

  /* =======================================
     CALENDAR CALCULATIONS
  ======================================= */

  const monthTitle = month.toLocaleDateString(
    'en-GB',
    {
      month: 'long',
      year: 'numeric',
    }
  );

  const year = month.getFullYear();
  const monthIndex = month.getMonth();

  const firstWeekday = new Date(
    year,
    monthIndex,
    1
  ).getDay();

  const monthDays = new Date(
    year,
    monthIndex + 1,
    0
  ).getDate();

  const cellsCount =
    Math.ceil((firstWeekday + monthDays) / 7) * 7;

  const cells = Array.from(
    { length: cellsCount },
    (_, i) => {
      const day = i - firstWeekday + 1;

      return day >= 1 && day <= monthDays
        ? day
        : null;
    }
  );

  const appointmentsByDay = useMemo(() => {
    const days = new Map();

    appointments.forEach((item) => {
      const key = localDateKey(bookingDate(item));

      if (!key) return;

      if (!days.has(key)) {
        days.set(key, []);
      }

      days.get(key).push(item);
    });

    return days;
  }, [appointments]);

  const openCalendarDate = (day) => {
    const key = localDateKey(
      new Date(year, monthIndex, day)
    );

    setDateFilter(key);
    setTab('All');
    setView('List');
  };

  const filtered = Boolean(
    search ||
      dateFilter ||
      staffFilter ||
      tab !== 'All'
  );

  /* =======================================
     PAGE RENDER
  ======================================= */

  return (
    <div className="ap-page">
      {/* PAGE HEADER */}

      <header className="ap-header">
        <div>
          <h1>Appointments</h1>

          <p>
            Manage your daily bookings and schedule.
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
                view === 'List' ? 'active' : ''
              }
              onClick={() => setView('List')}
              aria-pressed={view === 'List'}
            >
              <List size={15} />
              List
            </button>

            <button
              type="button"
              className={
                view === 'Calendar' ? 'active' : ''
              }
              onClick={() => setView('Calendar')}
              aria-pressed={view === 'Calendar'}
            >
              <CalendarDays size={15} />
              Calendar
            </button>
          </div>

          <button
            type="button"
            className="ap-primary"
            onClick={openNew}
          >
            <Plus size={16} />
            New Booking
          </button>
        </div>
      </header>

      {Notice}

      {loadError && (
        <div className="ap-error" role="alert">
          {loadError}

          <button
            type="button"
            onClick={() => loadAppointments()}
          >
            Retry
          </button>
        </div>
      )}

      {serverTotal != null && serverTotal > appointments.length && <p className="dp-form-note">Showing {appointments.length} returned records of {serverTotal}; backend list query parameters were not specified.</p>}
      {/* STATISTICS */}

      <section
        className="ap-stats"
        aria-label="Appointment statistics"
      >
        <Stat
          icon={CalendarDays}
          tone="coral"
          label="TODAY'S TOTAL"
          value={loading ? '—' : summary?.today_count ?? (serverTotal > appointments.length ? '—' : totals.today)}
        />

        <Stat
          icon={Clock3}
          tone="yellow"
          label="PENDING"
          value={loading ? '—' : summary?.pending_count ?? (serverTotal > appointments.length ? '—' : totals.pending)}
        />

        <Stat
          icon={CalendarCheck2}
          tone="green"
          label="SERVED"
          value={loading ? '—' : summary?.served_count ?? (serverTotal > appointments.length ? '—' : totals.served)}
        />

        <Stat
          icon={UserX}
          tone="red"
          label="NO SHOW"
          value={loading ? '—' : summary?.no_show_count ?? (serverTotal > appointments.length ? '—' : totals.noShow)}
        />
      </section>

      {/* LIST VIEW */}

      {view === 'List' ? (
        <section className="ap-list-panel">
          {/* STATUS TABS */}

          <div
            className="ap-status-tabs"
            role="tablist"
            aria-label="Appointment status"
          >
            {STATUSES.map((item) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab === item}
                className={
                  tab === item ? 'active' : ''
                }
                key={item}
                onClick={() => setTab(item)}
              >
                {item}
              </button>
            ))}
          </div>

          {/* FILTER TOOLBAR */}

          <div className="ap-filters">
            <label className="ap-search">
              <Search size={16} />

              <input
                aria-label="Search customer name"
                type="search"
                placeholder="Search customer name..."
                value={search}
                onChange={(event) =>
                  setSearch(event.target.value)
                }
              />
            </label>

            <div className="ap-filter-right">
              <input
                className="ap-date-filter"
                aria-label="Filter appointments by date"
                type="date"
                value={dateFilter}
                onChange={(event) =>
                  setDateFilter(event.target.value)
                }
              />

              <select
                aria-label="Filter by staff"
                value={staffFilter}
                onChange={(event) =>
                  setStaffFilter(event.target.value)
                }
              >
                <option value="">All Staff</option>

                {staff.map((member) => (
                  <option
                    key={
                      member.id ?? member.staff_id
                    }
                    value={String(
                      member.id ?? member.staff_id
                    )}
                  >
                    {member.name ||
                      member.full_name ||
                      'Staff member'}
                  </option>
                ))}
              </select>
            </div>
          </div>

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
                        <p>
                          Check the appointments API
                          connection and retry.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : visible.length === 0 ? (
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
                          {filtered ? (
                            'No appointments match these filters.'
                          ) : (
                            <>
                              Bookings your AI makes in
                              chats show up here.
                              <br />
                              You can also add one
                              yourself.
                            </>
                          )}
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
                  visible.slice((page-1)*20,page*20).map((item, index) => {
                    const id = bookingId(item);
                    const date = bookingDate(item);

                    const currentStatus =
                      normalizeStatus(item.status);

                    const phone =
                      item.phone ||
                      item.customer?.phone ||
                      '';

                    return (
                      <tr key={String(id ?? index)}>
                        <td>
                          <strong className="ap-cell-name">
                            {customerName(item)}
                          </strong>

                          {phone && (
                            <small className="ap-cell-sub">
                              {phone}
                            </small>
                          )}
                        </td>

                        <td>
                          {serviceName(item, services)}
                        </td>

                        <td>
                          {staffName(item, staff)}
                        </td>

                        <td>
                          {date
                            ? date.toLocaleString(
                                undefined,
                                {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                  hour: 'numeric',
                                  minute: '2-digit',
                                }
                              )
                            : '—'}
                        </td>

                        <td>
                          <span
                            className={
                              `ap-status-badge ap-badge-` +
                              statusValue(
                                currentStatus
                              )
                            }
                          >
                            {currentStatus}
                          </span>
                        </td>

                        <td>
                          <button type="button" className="ap-action-select" onClick={() => openDetails(item)}>View / Update</button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <DashboardPagination page={page} total={visible.length} onChange={setPage} disabled={loading}/>
        </section>
      ) : (
        /* CALENDAR VIEW */

        <section className="ap-calendar-panel">
          <div className="ap-calendar-toolbar">
            <strong>{monthTitle}</strong>

            <div className="ap-calendar-controls">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() =>
                  setMonth(
                    new Date(year, monthIndex - 1, 1)
                  )
                }
              >
                <ChevronLeft size={17} />
              </button>

              <button
                type="button"
                onClick={() =>
                  setMonth(
                    new Date(
                      new Date().getFullYear(),
                      new Date().getMonth(),
                      1
                    )
                  )
                }
              >
                Today
              </button>

              <button
                type="button"
                aria-label="Next month"
                onClick={() =>
                  setMonth(
                    new Date(year, monthIndex + 1, 1)
                  )
                }
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>

          <div className="ap-calendar-grid">
            {DAYS.map((day) => (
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

              const key = localDateKey(
                new Date(year, monthIndex, day)
              );

              const dayBookings =
                appointmentsByDay.get(key) || [];

              return (
                <button
                  type="button"
                  key={key}
                  className={`ap-calendar-day ${
                    key === today ? 'is-today' : ''
                  }`}
                  aria-label={`${day} ${monthTitle}, ${dayBookings.length} appointments. Show in list.`}
                  onClick={() =>
                    openCalendarDate(day)
                  }
                >
                  <span className="ap-calendar-number">
                    {day}
                  </span>

                  {dayBookings
                    .slice(0, 2)
                    .map((booking, idx) => (
                      <span
                        className="ap-calendar-event"
                        key={String(
                          bookingId(booking) ?? idx
                        )}
                      >
                        {customerName(booking)}
                      </span>
                    ))}

                  {dayBookings.length > 2 && (
                    <span className="ap-calendar-more">
                      +{dayBookings.length - 2} more
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {loading && (
            <p className="ap-calendar-note">
              Loading bookings...
            </p>
          )}
        </section>
      )}

      {/* NEW APPOINTMENT MODAL */}

      {details && <Modal title="Appointment details" error={detailError} onClose={()=>!changingId && setDetails(null)} footer={<><button type="button" className="dp-secondary-button" disabled={!!changingId} onClick={openReschedule}>Reschedule</button><button type="button" className="dp-primary-button" disabled={!!changingId} onClick={()=>detailStatus==='cancelled' && statusValue(normalizeStatus(details.status))!=='cancelled' ? setConfirmCancel(true):saveDetail()}>Save changes</button></>}>
        <p>{customerName(details)} · {details.phone || '—'}</p><p>{serviceName(details,services)} · {bookingDate(details)?.toLocaleString() || '—'}</p>
        <FormField label="Notes"><FieldTextarea value={detailNotes} onChange={e=>setDetailNotes(e.target.value)}/></FormField>
        <FormField label="Status"><select value={detailStatus} onChange={e=>setDetailStatus(e.target.value)}>{[...new Set([statusValue(normalizeStatus(details.status)),...(Array.isArray(details.allowed_transitions)?details.allowed_transitions.filter(v=>typeof v==='string'):[])])].map(v=><option key={v} value={v}>{normalizeStatus(v)}</option>)}</select></FormField>
      </Modal>}
      {confirmCancel && <ConfirmAction title="Cancel appointment?" description="The reserved slot will be released." busy={!!changingId} error={detailError} onClose={()=>setConfirmCancel(false)} onConfirm={saveDetail}/>}
      {formOpen && (
        <div
          className="ap-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !saving
            ) {
              setFormOpen(false);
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
                {editing ? "Reschedule Appointment" : "New Appointment"}
              </h2>

              <button
                type="button"
                aria-label="Close"
                onClick={() =>
                  !saving && setFormOpen(false)
                }
                disabled={saving}
              >
                <X size={19} />
              </button>
            </header>

            <form
              id="ap-booking-form"
              onSubmit={saveAppointment}
            >
              {formError && <p role="alert" className="dp-field-error">{formError}</p>}
              {Object.entries(fieldErrors).map(([field,error])=>error && <p key={field} className="dp-field-error">{field.replaceAll('_',' ')}: {error}</p>)}
              <div className="ap-modal-fields">
                <label className="ap-field">
                  Customer Name <b>*</b>

                  <input
                    autoFocus
                    type="text"
                    required
                    maxLength={150}
                    value={form.customer_name}
                    disabled={!!editing}
                    onChange={(event) =>
                      updateForm(
                        'customer_name',
                        event.target.value
                      )
                    }
                  />
                </label>

                <label className="ap-field">
                  Phone <b>*</b>

                  <input
                    type="tel"
                    required
                    maxLength={32}
                    placeholder="Phone number"
                    value={form.phone}
                    disabled={!!editing}
                    onChange={(event) =>
                      updateForm(
                        'phone',
                        event.target.value
                      )
                    }
                  />
                </label>

                <label className="ap-field">
                  Service <b>*</b>

                  <select
                    required
                    value={form.service_id}
                    disabled={!!editing}
                    onChange={(event) =>
                      updateForm(
                        'service_id',
                        event.target.value
                      )
                    }
                  >
                    <option value="">
                      Select service...
                    </option>

                    {editing && !services.some(service=>String(service.id ?? service.service_id)===String(form.service_id)) && <option value={form.service_id}>{selectedService?.name || serviceName(editing,services)}</option>}
                    {services.map((service) => (
                      <option
                        key={
                          service.id ??
                          service.service_id
                        }
                        value={
                          service.id ??
                          service.service_id
                        }
                      >
                        {service.name ||
                          service.title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ap-field">
                  Staff

                  <select
                    value={form.staff_id}
                    onChange={(event) =>
                      updateForm(
                        'staff_id',
                        event.target.value
                      )
                    }
                  >
                    <option value="">
                      Any staff
                    </option>

                    {staff.filter(person=>!selectedService?.assigned_staff_ids?.length || selectedService.assigned_staff_ids.includes(person.id ?? person.staff_id)).map((person) => (
                      <option
                        key={
                          person.id ??
                          person.staff_id
                        }
                        value={
                          person.id ??
                          person.staff_id
                        }
                      >
                        {person.name ||
                          person.full_name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ap-field">Location<select disabled={!!editing} value={form.location_id} onChange={e=>updateForm('location_id',e.target.value)}><option value="">Default location</option>{locations.map(location=><option key={location.id ?? location.location_id} value={location.id ?? location.location_id}>{location.name || 'Location'}</option>)}</select></label>
                {selectedService?.pricing_options?.some(option=>option.id ?? option.pricing_option_id) && <label className="ap-field">Pricing package<select disabled={!!editing} value={form.pricing_option_id} onChange={e=>updateForm('pricing_option_id',e.target.value)}><option value="">Select package</option>{selectedService.pricing_options.filter(option=>option.id ?? option.pricing_option_id).map(option=><option key={option.id ?? option.pricing_option_id} value={option.id ?? option.pricing_option_id}>{option.name}</option>)}</select></label>}
                {!editing && (selectedService?.intake_fields || []).filter(field=>typeof field==='string').map(field=><label className="ap-field" key={field}>{field}<input value={form.intake_answers[field] || ''} onChange={e=>updateForm('intake_answers',{...form.intake_answers,[field]:e.target.value})}/></label>)}
                <label className="ap-field">
                  Date <b>*</b>

                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(event) =>
                      updateForm(
                        'date',
                        event.target.value
                      )
                    }
                  />
                </label>

                <label className="ap-field">
                  Time <b>*</b>

                  <select required value={form.time} disabled={slotsLoading || !slots.length} onChange={e=>updateForm('time',e.target.value)}>
                    <option value="">{slotsLoading?'Checking availability…':'Select available time'}</option>
                    {slots.map(slot=><option key={slot.start_at} value={slot.start_at}>{new Date(slot.start_at).toLocaleString(undefined,{hour:'numeric',minute:'2-digit',...(timezone?{timeZone:timezone}:{})})}</option>)}
                  </select>
                  {timezone && <small>Timezone: {timezone}</small>}
                  {slotsError && <small role="alert">{slotsError}</small>}
                  {!slotsLoading && !slotsError && form.date && form.service_id && !slots.length && <small>No available slots.</small>}
                </label>

                <label className="ap-field ap-field-full">
                  Notes

                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={form.notes}
                    onChange={(event) =>
                      updateForm(
                        'notes',
                        event.target.value
                      )
                    }
                  />
                </label>
              </div>

              <div className="ap-modal-footer">
                <button
                  type="button"
                  className="ap-cancel"
                  onClick={() =>
                    setFormOpen(false)
                  }
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="ap-primary"
                  disabled={
                    saving || slotsLoading || !selectedService || !form.time ||
                    (!editing && services.length === 0)
                  }
                >
                  {saving
                    ? 'Saving...'
                    : editing ? 'Reschedule' : 'Book'}
                </button>
              </div>

              {!services.length && (
                <p className="ap-modal-hint">
                  A service must be configured
                  in your business before you
                  can create an appointment.
                </p>
              )}
            </form>
          </section>
        </div>
      )}
    </div>
  );
}