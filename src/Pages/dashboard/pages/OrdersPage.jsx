import {usePermission} from '../../../components/dashboard/campaigns/ReleaseUI';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Link,
  useSearchParams,
} from 'react-router-dom';

import {
  CheckCircle2,
  Clock3,
  Download,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  MessageSquare,
  ClipboardList,
  Send,
} from 'lucide-react';

import {
  ordersApi,
} from '../../../services/dashboard/orders.api.js';

import {
  productsApi,
} from '../../../services/dashboard/products.api.js';

import {
  chatsApi,
} from '../../../services/dashboard/chats.api.js';

import {
  EmptyState,
  FieldInput,
  FieldSelect,
  FieldTextarea,
  FormField,
  Modal,
  PageHeader,
  Panel,
  StatCard,
  StatGrid,
  Tabs,
} from '../../../components/dashboard/common/DashboardUI';

import {
  useDashboardToast,
} from '../../../components/dashboard/common/DashboardToastProvider';

import {
  getDashboardFormErrors,
} from '../../../components/dashboard/common/dashboardFormErrors';

import {
  ConfirmAction,
  DashboardPagination,
} from '../../../components/dashboard/common/DashboardControls';

import {
  downloadServerCsv,
  loadCatalogue,
  newRequestKey,
  unwrapCommerceRecord,
  versionOf,
} from '../../../services/dashboard/commerceHelpers';

import './OrdersPage.css';

/* ==========================================
   CONSTANTS
   ========================================== */

const PAGE_SIZE = 20;

const orderStatuses = [
  { label: 'All', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Confirmed', value: 'confirmed' },
  { label: 'Processing', value: 'processing' },
  { label: 'Shipped', value: 'shipped' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Cancelled', value: 'cancelled' },
];

const emptyForm = {
  customer_name: '',
  phone: '',
  address: '',
  notes: '',
  conversation_id: '',
};

const emptyItem = {
  product_id: '',
  name: '',
  price: '',
  quantity: 1,
};

/* ==========================================
   RESPONSE HELPERS
   ========================================== */

function orderId(order) {
  return String(
    order?.id ||
    order?.order_id ||
    ''
  );
}

function orderCustomer(order) {
  return (
    order?.customer_name ||
    order?.customer?.full_name ||
    order?.customer?.name ||
    (
      typeof order?.customer === 'string'
        ? order.customer
        : 'Customer'
    )
  );
}

function orderItems(order) {
  if (Array.isArray(order?.items)) {
    return order.items
      .map(item => (
        `${item.name || item.product_name || 'Item'}${
          item.quantity
            ? ` × ${item.quantity}`
            : ''
        }`
      ))
      .join(', ');
  }

  return (
    order?.item_summary ||
    order?.item ||
    '—'
  );
}

function orderStatus(order) {
  return String(
    order?.status || ''
  ).toLowerCase().replaceAll(' ', '_');
}

function statusLabel(value) {
  return (
    orderStatuses.find(
      item => item.value === value
    )?.label ||
    value ||
    '—'
  );
}

function formatDate(value, timezone) {
  if (!value) return '—';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '—';
  }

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

function money(value, currency) {
  if (
    value === null ||
    value === undefined ||
    value === '' ||
    !Number.isFinite(Number(value))
  ) {
    return '—';
  }

  return [
    currency,
    Number(value).toLocaleString(
      undefined,
      {
        maximumFractionDigits: 2,
      }
    ),
  ]
    .filter(Boolean)
    .join(' ');
}

function orderTotal(order) {
  return money(
    order?.total ??
      order?.total_amount ??
      order?.amount,

    order?.currency
  );
}

function conversationName(row) {
  return (
    row?.customer?.display_name ||
    row?.customer?.full_name ||
    row?.customer?.name ||
    row?.customer_name ||
    (
      row?.channel === 'webchat'
        ? 'Website visitor'
        : 'Customer'
    )
  );
}

function conversationLabel(row) {
  const channel =
    row.channel === 'whatsapp'
      ? 'WhatsApp'
      : 'Website Chat';

  return [
    conversationName(row),
    row?.customer?.phone_masked,
    channel,
  ]
    .filter(Boolean)
    .join(' · ');
}

function linkedConversationId(order) {
  return (
    order?.conversation_id ||
    order?.conversation?.id ||
    ''
  );
}

/* ==========================================
   CHANGE REQUEST BADGE
   ========================================== */

function ChangeRequestLink({ request }) {
  if (!request?.id) return null;

  return (
    <Link
      className="bb-order-change-request"
      to={`/dashboard/change-requests/${encodeURIComponent(
        request.id
      )}`}
    >
      <ClipboardList size={13} />
      Cancel requested
    </Link>
  );
}

/* ==========================================
   CONVERSATION SELECTOR

   Uses the existing Shared Chats API.
   Search and channel filter are server-side.
   ========================================== */

function ConversationSelector({
  value,
  onChange,
  disabled,
  error,
}) {
  const [channel, setChannel] =
    useState('whatsapp');

  const [search, setSearch] =
    useState('');

  const [rows, setRows] =
    useState([]);

  const [selectedLabel, setSelectedLabel] =
    useState('');

  const [cursor, setCursor] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState('');

  const [reload, setReload] =
    useState(0);

  const generation = useRef(0);

  useEffect(() => {
    const current = ++generation.current;

    const controller =
      new AbortController();

    setRows([]);
    setCursor(null);
    setLoading(true);
    setLoadError('');

    const timer = window.setTimeout(
      async () => {
        try {
          const data = await chatsApi.list({
            channel,
            search: search.trim(),
            limit: 25,
            signal: controller.signal,
          });

          if (
            current !== generation.current
          ) {
            return;
          }

          if (!Array.isArray(data?.items)) {
            throw new Error(
              'Invalid conversation list response.'
            );
          }

          setRows(data.items);

          setCursor(
            data.next_cursor || null
          );
        } catch (err) {
          if (
            controller.signal.aborted ||
            current !== generation.current
          ) {
            return;
          }

          setLoadError(
            err.message ||
              'Could not load conversations.'
          );
        } finally {
          if (
            !controller.signal.aborted &&
            current === generation.current
          ) {
            setLoading(false);
          }
        }
      },
      300
    );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      generation.current += 1;
    };
  }, [channel, search, reload]);

  const loadMore = async () => {
    if (!cursor || loading) return;

    const current = generation.current;

    setLoading(true);
    setLoadError('');

    try {
      const data = await chatsApi.list({
        channel,
        search: search.trim(),
        cursor,
        limit: 25,
      });

      if (
        current !== generation.current
      ) {
        return;
      }

      if (!Array.isArray(data?.items)) {
        throw new Error(
          'Invalid conversation list response.'
        );
      }

      setRows(previous => {
        const combined = new Map();

        [
          ...previous,
          ...data.items,
        ].forEach(row => {
          if (row.id) {
            combined.set(
              String(row.id),
              row
            );
          }
        });

        return Array.from(
          combined.values()
        );
      });

      setCursor(
        data.next_cursor || null
      );
    } catch (err) {
      if (
        current === generation.current
      ) {
        setLoadError(
          err.message ||
            'Could not load more conversations.'
        );
      }
    } finally {
      if (
        current === generation.current
      ) {
        setLoading(false);
      }
    }
  };

  const selectedOutsidePage =
    value &&
    !rows.some(
      row => String(row.id) === String(value)
    );

  return (
    <div className="dp-form-full bb-order-conversation-picker">
      <strong>Linked conversation</strong>

      <p className="dp-form-note">
        Optional. Link this order to a
        WhatsApp or website conversation
        to send a receipt later.
      </p>

      <div className="bb-order-conversation-filters">
        <FormField label="Channel">
          <FieldSelect
            disabled={disabled}
            value={channel}
            onChange={event =>
              setChannel(event.target.value)
            }
          >
            <option value="whatsapp">
              WhatsApp
            </option>

            <option value="webchat">
              Website Chat
            </option>
          </FieldSelect>
        </FormField>

        <FormField label="Search conversations">
          <FieldInput
            type="search"
            maxLength={100}
            disabled={disabled}
            value={search}
            placeholder="Customer name or phone"
            onChange={event =>
              setSearch(event.target.value)
            }
          />
        </FormField>
      </div>

      <FormField
        label="Select conversation"
        error={error}
      >
        <FieldSelect
          value={value}
          disabled={disabled}
          onChange={event => {
            const id = event.target.value;

            const selected = rows.find(
              row =>
                String(row.id) === id
            );

            setSelectedLabel(
              selected
                ? conversationLabel(selected)
                : ''
            );

            onChange(id);
          }}
        >
          <option value="">
            Do not link a conversation
          </option>

          {selectedOutsidePage && (
            <option value={value}>
              {selectedLabel ||
                'Selected conversation'}
            </option>
          )}

          {rows.map(row => (
            <option
              key={row.id}
              value={row.id}
            >
              {conversationLabel(row)}
            </option>
          ))}
        </FieldSelect>
      </FormField>

      {loading && (
        <small role="status">
          Loading conversations…
        </small>
      )}

      {!loading &&
        !loadError &&
        !rows.length && (
          <small>
            No matching conversations.
          </small>
        )}

      {loadError && (
        <div
          className="dp-field-error"
          role="alert"
        >
          {loadError}

          <button
            type="button"
            className="dp-text-button"
            disabled={disabled}
            onClick={() =>
              setReload(count => count + 1)
            }
          >
            Retry
          </button>
        </div>
      )}

      {cursor && (
        <button
          type="button"
          className="dp-secondary-button"
          disabled={loading || disabled}
          onClick={loadMore}
        >
          Load more conversations
        </button>
      )}
    </div>
  );
}

/* ==========================================
   ORDERS PAGE
   ========================================== */

export default function OrdersPage() {
  const canWrite=usePermission("orders:write"), canStatus=usePermission("orders:update_status"), canExport=usePermission("orders:export"), canSendReceipt=usePermission("conversations:reply");
  const [
    searchParams,
    setSearchParams,
  ] = useSearchParams();

  const toast = useDashboardToast();

  /* List state */

  const [orders, setOrders] =
    useState([]);

  const [summary, setSummary] =
    useState(null);

  const [serverTotal, setServerTotal] =
    useState(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState('');

  const [isExporting, setIsExporting] =
    useState(false);

  const listGeneration = useRef(0);

  /* Create order state */

  const [isOpen, setIsOpen] =
    useState(false);

  const [isSaving, setIsSaving] =
    useState(false);

  const [form, setForm] =
    useState(emptyForm);

  const [fieldErrors, setFieldErrors] =
    useState({});

  const [formError, setFormError] =
    useState('');

  const [catalog, setCatalog] =
    useState([]);

  const [lines, setLines] =
    useState([]);

  const [itemDraft, setItemDraft] =
    useState(emptyItem);

  const [lineError, setLineError] =
    useState('');

  const [removeIndex, setRemoveIndex] =
    useState(null);

  const requestKey = useRef(null);

  const createLock = useRef(false);

  /* Order detail state */

  const [details, setDetails] =
    useState(null);

  const [detailLoading, setDetailLoading] =
    useState(false);

  const [detailError, setDetailError] =
    useState('');

  const [detailFields, setDetailFields] =
    useState({});

  const [detailForm, setDetailForm] =
    useState({});

  const [cancelOrder, setCancelOrder] =
    useState(false);

  const [receiptConfirm, setReceiptConfirm] =
    useState(false);

  const [receiptError, setReceiptError] =
    useState('');

  const [statusUpdatingId, setStatusUpdatingId] =
    useState('');

  const [sendingReceipt, setSendingReceipt] =
    useState(false);

  const [detailReload, setDetailReload] =
    useState(0);

  const mutationLock = useRef(false);

  /* ==========================================
     URL FILTERS
     ========================================== */

  const requestedStatus =
    searchParams.get('status') || 'all';

  const activeStatus =
    orderStatuses.some(
      item =>
        item.value === requestedStatus
    )
      ? requestedStatus
      : 'all';

  const query =
    searchParams.get('q') || '';

  const requestedPage =
    Number(searchParams.get('page'));

  const page =
    Number.isInteger(requestedPage) &&
    requestedPage >= 1
      ? requestedPage
      : 1;

  const selectedOrderId =
    searchParams.get('order_id') || '';

  const dateFrom =
    searchParams.get('date_from') || '';

  const dateTo =
    searchParams.get('date_to') || '';

  const parsedFrom =
    dateFrom ? new Date(dateFrom) : null;

  const parsedTo =
    dateTo ? new Date(dateTo) : null;

  const invalidDates =
    (
      parsedFrom &&
      Number.isNaN(parsedFrom.getTime())
    ) ||
    (
      parsedTo &&
      Number.isNaN(parsedTo.getTime())
    ) ||
    (
      parsedFrom &&
      parsedTo &&
      parsedFrom > parsedTo
    );

  const dateFromIso =
    dateFrom && !invalidDates
      ? parsedFrom.toISOString()
      : undefined;

  const dateToIso =
    dateTo && !invalidDates
      ? parsedTo.toISOString()
      : undefined;

  /* ==========================================
     SERVER PAGINATION
     ========================================== */

  const loadOrders = useCallback(
    async ({
      notify = false,
      signal,
    } = {}) => {
      const generation =
        ++listGeneration.current;

      if (invalidDates) {
        setOrders([]);
        setServerTotal(null);
        setSummary(null);
        setLoadError(
          'Select a valid date range.'
        );
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setLoadError('');

      try {
        const response =
          await ordersApi.list({
            search: query,
            status:
              activeStatus === 'all'
                ? undefined
                : activeStatus,
            page,
            page_size: PAGE_SIZE,
            date_from: dateFromIso,
            date_to: dateToIso,
            signal,
          });

        if (
          signal?.aborted ||
          generation !==
            listGeneration.current
        ) {
          return;
        }

        if (
          !Array.isArray(response?.items) ||
          !Number.isInteger(response?.total) ||
          response.total < 0
        ) {
          throw new Error(
            'The backend did not return a valid order list.'
          );
        }

        setSummary(
          response.summary || null
        );

        setServerTotal(
          response.total
        );

        const lastPage = Math.max(
          1,
          Math.ceil(
            response.total / PAGE_SIZE
          )
        );

        if (page > lastPage) {
          setOrders([]);

          setSearchParams(
            previous => {
              const next =
                new URLSearchParams(previous);

              next.set(
                'page',
                String(lastPage)
              );

              return next;
            },
            {
              replace: true,
            }
          );

          return;
        }

        setOrders(response.items);

        if (notify) {
          toast.success(
            'Orders refreshed',
            'Latest order records were loaded.'
          );
        }
      } catch (error) {
        if (
          signal?.aborted ||
          generation !==
            listGeneration.current
        ) {
          return;
        }

        const message =
          error?.message ||
          'Could not load orders.';

        setOrders([]);
        setSummary(null);
        setServerTotal(null);
        setLoadError(message);

        if (notify) {
          toast.error(
            'Could not refresh orders',
            message
          );
        }
      } finally {
        if (
          !signal?.aborted &&
          generation ===
            listGeneration.current
        ) {
          setIsLoading(false);
        }
      }
    },
    [
      query,
      activeStatus,
      page,
      dateFromIso,
      dateToIso,
      invalidDates,
      setSearchParams,
      toast,
    ]
  );

  /* Debounced search and race protection */

  useEffect(() => {
    const controller =
      new AbortController();

    setIsLoading(true);

    const timer = window.setTimeout(
      () => {
        loadOrders({
          signal: controller.signal,
        });
      },
      300
    );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      listGeneration.current += 1;
    };
  }, [loadOrders]);

  /* ==========================================
     FILTER CONTROLS
     ========================================== */

  const updateParam = (key, value) => {
    setSearchParams(
      previous => {
        const next =
          new URLSearchParams(previous);

        if (
          !value ||
          (
            key === 'status' &&
            value === 'all'
          )
        ) {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }

        if (key !== 'page') {
          next.delete('page');
        }

        return next;
      },
      {
        replace: true,
      }
    );
  };

  const clearFilters = () => {
    setSearchParams(
      previous => {
        const next =
          new URLSearchParams(previous);

        [
          'q',
          'status',
          'page',
          'date_from',
          'date_to',
        ].forEach(key =>
          next.delete(key)
        );

        return next;
      },
      {
        replace: true,
      }
    );
  };

  /* ==========================================
     PRODUCT CATALOGUE
     ========================================== */

  useEffect(() => {
    if (
      !isOpen ||
      !productsApi.isConfigured()
    ) {
      return undefined;
    }

    let active = true;

    loadCatalogue(
      productsApi,
      {
        is_active: true,
      }
    )
      .then(response => {
        if (active) {
          setCatalog(response);
        }
      })
      .catch(error => {
        if (active) {
          setCatalog([]);

          toast.warning(
            'Product catalogue unavailable',
            error?.message ||
              'You can still enter custom order items.'
          );
        }
      });

    return () => {
      active = false;
    };
  }, [isOpen, toast]);

  const calculatedTotal =
    lines.reduce(
      (sum, line) =>
        sum +
        Number(line.price) *
          Number(line.quantity),
      0
    );

  /* ==========================================
     CREATE ORDER
     ========================================== */

  const openEditor = () => {
    setFieldErrors({});
    setFormError('');
    setLineError('');
    setIsOpen(true);
  };

  const updateForm = (key, value) => {
    setForm(current => ({
      ...current,
      [key]: value,
    }));

    setFieldErrors(current => ({
      ...current,
      [
        key === 'address'
          ? 'delivery_address'
          : key
      ]: '',
    }));

    setFormError('');
  };

  const addLine = () => {
    const quantity =
      Number(itemDraft.quantity);

    const price =
      Number(itemDraft.price);

    if (
      !itemDraft.name.trim() ||
      itemDraft.price === '' ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      setLineError(
        'Enter an item name, valid price and whole-number quantity of at least one.'
      );

      toast.warning(
        'Check order item',
        'Correct the highlighted order-item fields.'
      );

      return;
    }

    setLines(current => [
      ...current,
      {
        ...itemDraft,
        name: itemDraft.name.trim(),
        price,
        quantity,
      },
    ]);

    setItemDraft(emptyItem);
    setLineError('');

    setFieldErrors(current => ({
      ...current,
      items: '',
    }));
  };

  const createOrder = async event => {
    event.preventDefault();

    if (createLock.current) return;

    const errors = {};

    if (!form.customer_name.trim()) {
      errors.customer_name =
        'Customer name is required.';
    }

    if (!form.phone.trim()) {
      errors.phone =
        'Phone number is required.';
    }

    if (!form.address.trim()) {
      errors.delivery_address =
        'Delivery address is required.';
    }

    if (!lines.length) {
      errors.items =
        'Add at least one order item.';
    }

    if (Object.keys(errors).length) {
      setFieldErrors(errors);

      toast.warning(
        'Order form needs attention',
        'Please correct the fields inside the popup.'
      );

      return;
    }

    createLock.current = true;

    setFieldErrors({});
    setFormError('');
    setIsSaving(true);

    const pendingId = toast.loading(
      'Creating order',
      'Sending your order to the backend…'
    );

    try {
      const body = {
        customer_name:
          form.customer_name.trim(),

        phone:
          form.phone.trim(),

        delivery_address:
          form.address.trim(),

        items: lines.map(line =>
          line.product_id
            ? {
                product_id:
                  line.product_id,

                quantity:
                  line.quantity,
              }
            : {
                name:
                  line.name,

                quantity:
                  line.quantity,

                unit_price:
                  line.price,
              }
        ),

        notes:
          form.notes.trim(),

        ...(form.conversation_id
          ? {
              conversation_id:
                form.conversation_id,
            }
          : {}),
      };

      const signature =
        JSON.stringify(body);

      if (
        requestKey.current?.signature !==
        signature
      ) {
        requestKey.current = {
          signature,
          key: newRequestKey(),
        };
      }

      await ordersApi.create({
        ...body,

        idempotency_key:
          requestKey.current.key,
      });

      requestKey.current = null;

      setForm(emptyForm);
      setLines([]);
      setItemDraft(emptyItem);
      setIsOpen(false);

      toast.update(
        pendingId,
        'success',
        'Order created',
        'The backend saved your order.'
      );

      await loadOrders();
    } catch (error) {
      const parsed =
        getDashboardFormErrors(
          error,
          {
            delivery_address:
              'delivery_address',

            items_description:
              'items',
          }
        );

      setFieldErrors(parsed.fields);
      setFormError(parsed.summary);

      toast.update(
        pendingId,
        'error',
        'Order could not be saved',
        parsed.summary
      );
    } finally {
      createLock.current = false;
      setIsSaving(false);
    }
  };

  /* ==========================================
     ORDER DETAILS / DEEP LINK
     ========================================== */

  const openDetails = order => {
    const id = orderId(order);

    if (!id) return;

    setSearchParams(
      previous => {
        const next =
          new URLSearchParams(previous);

        next.set('order_id', id);

        return next;
      },
      {
        replace: true,
      }
    );
  };

  const closeDetails = () => {
    if (mutationLock.current) return;

    setSearchParams(
      previous => {
        const next =
          new URLSearchParams(previous);

        next.delete('order_id');

        return next;
      },
      {
        replace: true,
      }
    );

    setDetails(null);
    setDetailError('');
    setDetailFields({});
    setCancelOrder(false);
    setReceiptConfirm(false);
    setReceiptError('');
  };

  useEffect(() => {
    const controller =
      new AbortController();

    setDetails(null);
    setDetailError('');
    setDetailFields({});
    setCancelOrder(false);
    setReceiptConfirm(false);
    setReceiptError('');

    if (!selectedOrderId) {
      setDetailLoading(false);

      return () =>
        controller.abort();
    }

    setDetailLoading(true);

    ordersApi
      .get(
        selectedOrderId,
        controller.signal
      )
      .then(response => {
        if (controller.signal.aborted) {
          return;
        }

        const data =
          unwrapCommerceRecord(
            response,
            'order'
          );

        if (
          orderId(data) !==
          selectedOrderId
        ) {
          throw new Error(
            'The backend returned a different order.'
          );
        }

        const detail = {
          ...data,

          allowed_transitions:
            response?.allowed_transitions ??
            data.allowed_transitions ??
            [],
        };

        setDetails(detail);

        setDetailForm({
          notes:
            detail.notes ?? '',

          delivery_address:
            detail.delivery_address ?? '',

          status:
            orderStatus(detail),
        });
      })
      .catch(error => {
        if (
          !controller.signal.aborted
        ) {
          setDetailError(
            error.message ||
              'Order details could not be loaded.'
          );
        }
      })
      .finally(() => {
        if (
          !controller.signal.aborted
        ) {
          setDetailLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    selectedOrderId,
    detailReload,
  ]);

  const updateDetailForm = (key, value) => {
    setDetailForm(previous => ({
      ...previous,
      [key]: value,
    }));

    setDetailFields(previous => ({
      ...previous,
      [key]: '',
    }));

    setDetailError('');
  };

  /* ==========================================
     SAVE ORDER DETAILS
     ========================================== */

  const saveDetails = async () => {
    if (
      !details ||
      mutationLock.current
    ) {
      return;
    }

    mutationLock.current = true;

    const id = orderId(details);

    setStatusUpdatingId(id);
    setDetailError('');
    setDetailFields({});

    const toastId = toast.loading(
      'Updating order',
      'Waiting for backend confirmation.'
    );

    try {
      const body = {
        expected_version:
          versionOf(details),

        notes:
          detailForm.notes,

        delivery_address:
          detailForm.delivery_address,
      };

      if (
        detailForm.status !==
        orderStatus(details)
      ) {
        body.status =
          detailForm.status;
      }

      await ordersApi.update(
        id,
        body
      );

      toast.update(
        toastId,
        'success',
        'Order updated',
        'The backend confirmed the changes.'
      );

      setCancelOrder(false);

      mutationLock.current = false;

      closeDetails();

      await loadOrders();
    } catch (error) {
      const parsed =
        getDashboardFormErrors(error);

      setDetailFields(parsed.fields);
      setDetailError(parsed.summary);

      toast.update(
        toastId,
        'error',
        'Order update failed',
        parsed.summary
      );

      if (
        error.code ===
        'RESOURCE_409_STALE'
      ) {
        setCancelOrder(false);
        setDetailReload(value => value + 1);
        loadOrders();
      }
    } finally {
      mutationLock.current = false;
      setStatusUpdatingId('');
    }
  };

  /* ==========================================
     SEND RECEIPT TO LINKED CHAT
     ========================================== */

  const sendReceipt = async () => {
    if (
      !details ||
      !linkedConversationId(details) ||
      mutationLock.current
    ) {
      return;
    }

    mutationLock.current = true;

    setSendingReceipt(true);
    setReceiptError('');

    const toastId = toast.loading(
      'Sending receipt',
      'Sending the order receipt to the linked chat.'
    );

    try {
      const response =
        await ordersApi.sendReceipt(
          orderId(details)
        );

      setReceiptConfirm(false);

      if (response?.replayed === true && response?.message?.deleted_at) {
        toast.update(
          toastId,
          'warning',
          'Receipt was deleted',
          'This receipt was deleted for everyone and cannot be sent again for this order.'
        );
      } else if (response?.replayed === true) {
        toast.update(
          toastId,
          'success',
          'Receipt already sent',
          'No duplicate receipt was created.'
        );
      } else {
        toast.update(
          toastId,
          'success',
          'Receipt sent',
          'The backend confirmed the receipt message.'
        );
      }
    } catch (error) {
      const parsed =
        getDashboardFormErrors(error);

      const message =
        error.code ===
        'CONVERSATION_409_NOT_SENDABLE'
          ? `${
              parsed.summary
            } Open the linked chat and check whether Human mode is required.`
          : parsed.summary;

      setReceiptError(message);

      toast.update(
        toastId,
        'error',
        'Receipt could not be sent',
        message
      );
    } finally {
      mutationLock.current = false;
      setSendingReceipt(false);
    }
  };

  /* ==========================================
     SERVER CSV EXPORT
     ========================================== */

  const exportOrders = async () => {
    if (
      isExporting ||
      invalidDates
    ) {
      return;
    }

    setIsExporting(true);

    const toastId = toast.loading(
      'Exporting orders',
      'Preparing the filtered CSV file.'
    );

    try {
      const csv =
        await ordersApi.exportCsv({
          search: query,

          status:
            activeStatus === 'all'
              ? undefined
              : activeStatus,

          date_from: dateFromIso,

          date_to: dateToIso,
        });

      downloadServerCsv(
        csv,
        'bellbee-orders.csv'
      );

      toast.update(
        toastId,
        'success',
        'Orders exported',
        'Your filtered CSV is ready.'
      );
    } catch (error) {
      toast.update(
        toastId,
        'error',
        'Export failed',
        error.message
      );
    } finally {
      setIsExporting(false);
    }
  };

  /* ==========================================
     AUTHORITATIVE BACKEND SUMMARY
     ========================================== */

  const revenue =
    money(
      summary?.revenue_today,
      summary?.currency
    );

  const pendingCount =
    summary?.pending_count ??
    summary?.pending_orders ??
    '—';

  const shippingCount =
    summary?.shipping_orders ??
    summary?.shipping_count ??
    '—';

  const deliveredCount =
    summary?.delivered_count ??
    summary?.delivered_orders ??
    '—';

  const changeRequestsPending =
    summary?.change_requests_pending;

  const detailBusy =
    Boolean(statusUpdatingId) ||
    sendingReceipt;

  const hasFilters =
    Boolean(query) ||
    activeStatus !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  /* ==========================================
     MAIN PAGE
     ========================================== */

  return (
    <div className="bb-orders-premium">

      <PageHeader
        eyebrow="YOUR BUSINESS SALES"
        title="Orders"
        description="Follow every sale from the first request to delivery."
        actions={
          <>
            <button
              type="button"
              className="dp-secondary-button"
              disabled={isLoading}
              onClick={() =>
                loadOrders({
                  notify: true,
                })
              }
            >
              <RefreshCw size={15} />
              Refresh
            </button>

            {canExport && <button
              type="button"
              className="dp-secondary-button"
              disabled={
                isLoading ||
                isExporting ||
                invalidDates
              }
              onClick={exportOrders}
            >
              <Download size={14} />

              {isExporting
                ? 'Exporting…'
                : hasFilters
                  ? 'Export filtered'
                  : 'Export all'}
            </button>}

            {canWrite && <button
              type="button"
              className="dp-primary-button"
              onClick={openEditor}
            >
              <Plus size={15} />
              Create Order
            </button>}
          </>
        }
      />

      {loadError && (
        <div
          className="dp-inline-notice dp-api-error"
          role="alert"
        >
          {loadError}
        </div>
      )}

      <StatGrid columns={4}>
        <StatCard
          label="Revenue Today"
          value={
            isLoading ? '—' : revenue
          }
          icon={ShoppingBag}
          note={summary?.timezone}
        />

        <StatCard
          label="Pending"
          value={
            isLoading
              ? '—'
              : pendingCount
          }
          icon={Clock3}
          accent="yellow"
        />

        <StatCard
          label="Shipping"
          value={
            isLoading
              ? '—'
              : shippingCount
          }
          icon={Truck}
          accent="lavender"
        />

        <StatCard
          label="Delivered"
          value={
            isLoading
              ? '—'
              : deliveredCount
          }
          icon={CheckCircle2}
          accent="green"
        />
      </StatGrid>

      {changeRequestsPending != null && (
        <Link
          className="bb-orders-request-summary"
          to="/dashboard/change-requests"
        >
          <ClipboardList size={20} />

          <div>
            <strong>
              Order change requests
            </strong>

            <small>
              Review customer cancellation
              requests.
            </small>
          </div>

          <span>
            {changeRequestsPending} pending
          </span>
        </Link>
      )}

      {/* Order records */}

      <Panel className="dp-orders-panel">

        <div className="bb-orders-section-heading">
          <div>
            <span>ORDER ACTIVITY</span>

            <h2>
              Latest customer orders
            </h2>
          </div>

          <span>
            {isLoading ||
            serverTotal == null
              ? '—'
              : serverTotal}
            {' '}orders
          </span>
        </div>

        {/* Server-side search */}

        <label className="dp-search-input dp-orders-search">
          <Search size={16} />

          <input
            type="search"
            value={query}
            onChange={event =>
              updateParam(
                'q',
                event.target.value
              )
            }
            placeholder="Search customer, phone or order number…"
          />
        </label>

        {/* Date filters */}

        <div className="bb-orders-date-filters">
          <FormField
            label="From date and time"
            hint="Local browser time"
          >
            <FieldInput
              type="datetime-local"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={event =>
                updateParam(
                  'date_from',
                  event.target.value
                )
              }
            />
          </FormField>

          <FormField
            label="To date and time"
            hint="Local browser time"
          >
            <FieldInput
              type="datetime-local"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={event =>
                updateParam(
                  'date_to',
                  event.target.value
                )
              }
            />
          </FormField>

          {hasFilters && (
            <button
              type="button"
              className="dp-secondary-button"
              onClick={clearFilters}
            >
              Reset filters
            </button>
          )}
        </div>

        <Tabs
          items={orderStatuses.map(
            item => item.label
          )}
          active={statusLabel(activeStatus)}
          onChange={label =>
            updateParam(
              'status',

              orderStatuses.find(
                item =>
                  item.label === label
              )?.value || 'all'
            )
          }
        />

        {isLoading ? (
          <div
            className="dp-api-empty-state"
            role="status"
          >
            Loading orders…
          </div>
        ) : loadError ? (
          <div className="dp-api-empty-state">
            <ShoppingBag size={22} />

            <strong>
              Orders couldn't be loaded
            </strong>

            <p>
              Check your filters or
              connection and refresh.
            </p>
          </div>
        ) : orders.length ? (
          <div className="bb-orders-table-scroll">

            <div className="dp-data-list dp-orders-table">

              <div className="dp-data-list-heading">
                <span>Customer / Order</span>
                <span>Items</span>
                <span>Total</span>
                <span>Status</span>
                <span>Date</span>
                <span>Actions</span>
              </div>

              {orders.map(order => {
                const id =
                  orderId(order);

                const status =
                  orderStatus(order);

                return (
                  <div
                    className="dp-data-list-row"
                    key={id}
                  >
                    <div className="bb-order-customer-cell">
                      <strong>
                        {orderCustomer(order)}
                      </strong>

                      <small>
                        {order.phone ||
                          order.customer?.phone ||
                          '—'}
                      </small>

                      <small className="bb-order-reference">
                        {order.order_number ||
                          '—'}
                      </small>
                    </div>

                    <span>
                      {orderItems(order)}
                    </span>

                    <strong>
                      {orderTotal(order)}
                    </strong>

                    <div className="bb-order-status-cell">
                      <span
                        className={`dp-status-pill ${
                          status === 'delivered'
                            ? 'success'
                            : status === 'cancelled'
                              ? 'danger'
                              : status === 'shipped'
                                ? 'info'
                                : 'warning'
                        }`}
                      >
                        {statusLabel(status)}
                      </span>

                      <ChangeRequestLink
                        request={
                          order.pending_change_request
                        }
                      />
                    </div>

                    <time>
                      {formatDate(
                        order.created_at ||
                          order.date ||
                          order.order_date,

                        summary?.timezone
                      )}
                    </time>

                    <button
                      type="button"
                      className="dp-text-button"
                      disabled={!id}
                      onClick={() =>
                        openDetails(order)
                      }
                    >
                      View / Update
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : hasFilters ? (
          <EmptyState
            icon={Search}
            title="No matching orders"
            description="Try changing the search or filters."
            buttonText="Clear filters"
            onAction={clearFilters}
          />
        ) : (
          <EmptyState
            icon={ShoppingBag}
            title="No orders yet"
            description="Orders placed in chat will appear here. You can also create one manually."
            buttonText={canWrite?"Add order":undefined}
            onAction={canWrite?openEditor:undefined}
          />
        )}

        {!loadError &&
          serverTotal != null && (
            <DashboardPagination
              page={page}
              total={serverTotal}
              pageSize={PAGE_SIZE}
              disabled={isLoading}
              onChange={value =>
                updateParam(
                  'page',
                  value
                )
              }
            />
          )}
      </Panel>

      {/* Order detail modal */}

      {selectedOrderId && (
        <Modal
          title={
            details
              ? `Order ${
                  details.order_number ||
                  orderId(details)
                }`
              : 'Order details'
          }
          error={detailError}
          onClose={closeDetails}
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={detailBusy}
                onClick={closeDetails}
              >
                Close
              </button>

              {details && (canWrite || canStatus) && (
                <button
                  type="button"
                  className="dp-primary-button"
                  disabled={
                    detailBusy ||
                    detailLoading
                  }
                  onClick={() =>
                    detailForm.status ===
                      'cancelled' &&
                    orderStatus(details) !==
                      'cancelled'
                      ? setCancelOrder(true)
                      : saveDetails()
                  }
                >
                  {statusUpdatingId
                    ? 'Saving…'
                    : 'Save changes'}
                </button>
              )}
            </>
          }
        >
          {detailLoading ? (
            <p role="status">
              Loading order details…
            </p>
          ) : details ? (
            <>
              <div className="bb-order-detail-summary">
                <p>
                  {orderCustomer(details)}
                  {' · '}
                  {details.phone || '—'}
                </p>

                <p>
                  {orderItems(details)}
                </p>

                <strong>
                  Total: {orderTotal(details)}
                </strong>
              </div>

              <ChangeRequestLink
                request={
                  details.pending_change_request
                }
              />

              {/* Linked chat */}

              {linkedConversationId(details) && (
                <div className="bb-order-receipt-panel">

                  <div>
                    <strong>
                      Linked conversation
                    </strong>

                    <p className="dp-form-note">
                      Send the order receipt
                      when the conversation
                      is in Human mode.
                    </p>
                  </div>

                  <div className="bb-order-receipt-actions">

                    <Link
                      className="dp-secondary-button"
                      to={`/dashboard/chats?conversation_id=${encodeURIComponent(
                        linkedConversationId(
                          details
                        )
                      )}`}
                    >
                      <MessageSquare size={15} />
                      Open chat
                    </Link>

                    {canWrite && canSendReceipt && <button
                      type="button"
                      className="dp-primary-button"
                      disabled={detailBusy}
                      onClick={() => {
                        setReceiptError('');
                        setReceiptConfirm(true);
                      }}
                    >
                      <Send size={15} />
                      Send Receipt
                    </button>}
                  </div>
                </div>
              )}

              <FormField
                label="Delivery address"
                error={
                  detailFields.delivery_address
                }
              >
                <FieldTextarea
                  disabled={detailBusy}
                  value={
                    detailForm.delivery_address
                  }
                  onChange={event =>
                    updateDetailForm(
                      'delivery_address',
                      event.target.value
                    )
                  }
                />
              </FormField>

              <FormField
                label="Notes"
                error={detailFields.notes}
              >
                <FieldTextarea
                  disabled={detailBusy}
                  value={detailForm.notes}
                  onChange={event =>
                    updateDetailForm(
                      'notes',
                      event.target.value
                    )
                  }
                />
              </FormField>

              <FormField
                label="Status"
                error={detailFields.status}
              >
                <FieldSelect
                  disabled={detailBusy}
                  value={detailForm.status}
                  onChange={event =>
                    updateDetailForm(
                      'status',
                      event.target.value
                    )
                  }
                >
                  {[
                    ...new Set([
                      orderStatus(details),

                      ...(
                        Array.isArray(
                          details.allowed_transitions
                        )
                          ? details.allowed_transitions.filter(
                              value =>
                                typeof value ===
                                'string'
                            )
                          : []
                      ),
                    ]),
                  ].map(value => (
                    <option
                      key={value}
                      value={value}
                    >
                      {statusLabel(value)}
                    </option>
                  ))}
                </FieldSelect>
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

      {/* Cancel order confirmation */}

      {cancelOrder && details && (
        <ConfirmAction
          title="Cancel order?"
          description="The order will be cancelled and eligible stock restored according to backend rules."
          busy={Boolean(statusUpdatingId)}
          error={detailError}
          onClose={() =>
            setCancelOrder(false)
          }
          onConfirm={saveDetails}
        />
      )}

      {/* Receipt confirmation */}

      {receiptConfirm && details && (
        <ConfirmAction
          title="Send order receipt?"
          description="The receipt will be sent to the linked customer conversation. The backend prevents duplicate receipts."
          busy={sendingReceipt}
          error={receiptError}
          onClose={() =>
            setReceiptConfirm(false)
          }
          onConfirm={sendReceipt}
        />
      )}

      {/* Remove item confirmation */}

      {removeIndex !== null && (
        <ConfirmAction
          title="Remove item?"
          description="This item will be removed from the unsaved order."
          onClose={() =>
            setRemoveIndex(null)
          }
          onConfirm={() => {
            setLines(items =>
              items.filter(
                (_, index) =>
                  index !== removeIndex
              )
            );

            setRemoveIndex(null);
          }}
        />
      )}

      {/* Create order modal */}

      {isOpen && (
        <Modal
          title="Create order"
          description="Add an order to your business records."
          error={formError}
          onClose={() => {
            if (!isSaving) {
              setIsOpen(false);
            }
          }}
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={isSaving}
                onClick={() =>
                  setIsOpen(false)
                }
              >
                Cancel
              </button>

              <button
                type="submit"
                form="order-form"
                className="dp-primary-button"
                disabled={isSaving}
              >
                {isSaving
                  ? 'Saving…'
                  : 'Create order'}

                <Plus size={14} />
              </button>
            </>
          }
        >
          <form
            id="order-form"
            className="dp-form-grid"
            noValidate
            onSubmit={createOrder}
          >
            <FormField
              label="Customer name"
              error={
                fieldErrors.customer_name
              }
            >
              <FieldInput
                required
                disabled={isSaving}
                value={form.customer_name}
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
            </FormField>

            <FormField
              label="Phone number"
              error={fieldErrors.phone}
            >
              <FieldInput
                required
                type="tel"
                disabled={isSaving}
                value={form.phone}
                aria-invalid={
                  Boolean(fieldErrors.phone)
                }
                onChange={event =>
                  updateForm(
                    'phone',
                    event.target.value
                  )
                }
              />
            </FormField>

            <FormField
              label="Delivery address"
              className="dp-form-full"
              error={
                fieldErrors.delivery_address
              }
            >
              <FieldTextarea
                required
                rows={2}
                disabled={isSaving}
                value={form.address}
                aria-invalid={
                  Boolean(
                    fieldErrors.delivery_address
                  )
                }
                onChange={event =>
                  updateForm(
                    'address',
                    event.target.value
                  )
                }
              />
            </FormField>

            {/* Optional conversation */}

            <ConversationSelector
              value={form.conversation_id}
              disabled={isSaving}
              error={
                fieldErrors.conversation_id
              }
              onChange={value =>
                updateForm(
                  'conversation_id',
                  value
                )
              }
            />

            {/* Order items */}

            <div className="dp-form-full dp-order-line-builder">
              <strong>
                Order items
              </strong>

              {catalog.length > 0 && (
                <FormField
                  label="Search catalogue / choose a product"
                >
                  <FieldInput
                    list="order-catalog-options"
                    disabled={isSaving}
                    value={itemDraft.name}
                    placeholder="Choose a product or type custom item"
                    onChange={event => {
                      const name =
                        event.target.value;

                      const match =
                        catalog.find(
                          product =>
                            product.name === name
                        );

                      setItemDraft(current => ({
                        ...current,

                        name,

                        product_id: match
                          ? String(
                              match.id ||
                              match.product_id
                            )
                          : '',

                        price:
                          match?.price != null
                            ? String(match.price)
                            : '',
                      }));

                      setLineError('');
                    }}
                  />

                  <datalist id="order-catalog-options">
                    {catalog.map(product => (
                      <option
                        key={
                          product.id ||
                          product.product_id
                        }
                        value={product.name}
                      />
                    ))}
                  </datalist>
                </FormField>
              )}

              <div className="dp-order-item-grid">

                <FormField label="Custom item / product name">
                  <FieldInput
                    disabled={isSaving}
                    value={itemDraft.name}
                    placeholder="Item name"
                    onChange={event => {
                      setItemDraft(current => ({
                        ...current,
                        name: event.target.value,
                        product_id: '',
                        price:
                          current.product_id
                            ? ''
                            : current.price,
                      }));

                      setLineError('');
                    }}
                  />
                </FormField>

                <FormField label="Unit price (workspace currency)">
                  <FieldInput
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={
                      isSaving ||
                      Boolean(
                        itemDraft.product_id
                      )
                    }
                    value={itemDraft.price}
                    onChange={event => {
                      setItemDraft(current => ({
                        ...current,
                        price: event.target.value,
                      }));

                      setLineError('');
                    }}
                  />
                </FormField>

                <FormField label="Quantity">
                  <FieldInput
                    type="number"
                    min="1"
                    step="1"
                    disabled={isSaving}
                    value={itemDraft.quantity}
                    onChange={event => {
                      setItemDraft(current => ({
                        ...current,
                        quantity: event.target.value,
                      }));

                      setLineError('');
                    }}
                  />
                </FormField>

                <button
                  type="button"
                  className="dp-secondary-button"
                  disabled={isSaving}
                  onClick={addLine}
                >
                  <Plus size={14} />
                  Add item
                </button>
              </div>

              {(lineError ||
                fieldErrors.items) && (
                <small
                  className="dp-field-error"
                  role="alert"
                >
                  {lineError ||
                    fieldErrors.items}
                </small>
              )}

              {lines.map((line, index) => (
                <div
                  className="dp-order-item-row"
                  key={`${line.name}-${index}`}
                >
                  <span>
                    {line.name}
                    {' × '}
                    {line.quantity}
                  </span>

                  <strong>
                    {(
                      line.price *
                      line.quantity
                    ).toLocaleString()}
                  </strong>

                  <button
                    type="button"
                    className="dp-text-button"
                    disabled={isSaving}
                    onClick={() =>
                      setRemoveIndex(index)
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="dp-form-full dp-order-calculated-total">
              <strong>
                Estimated total
                (server confirms price)
              </strong>

              <strong>
                {calculatedTotal.toLocaleString(
                  undefined,
                  {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }
                )}
              </strong>
            </div>

            <FormField
              label="Notes"
              className="dp-form-full"
              error={fieldErrors.notes}
            >
              <FieldInput
                disabled={isSaving}
                value={form.notes}
                onChange={event =>
                  updateForm(
                    'notes',
                    event.target.value
                  )
                }
              />
            </FormField>
          </form>
        </Modal>
      )}
    </div>
  );
}