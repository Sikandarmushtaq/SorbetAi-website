import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock3, Download, Plus, RefreshCw, Search, ShoppingBag, Truck } from 'lucide-react';
import { ordersApi } from '../../../services/dashboard/orders.api.js';
import { productsApi } from '../../../services/dashboard/products.api.js';
import {
  EmptyState, FieldInput, FieldTextarea, FormField, Modal,
  PageHeader, Panel, StatCard, StatGrid, Tabs,
} from '../../../components/dashboard/common/DashboardUI';
import { useDashboardToast } from '../../../components/dashboard/common/DashboardToastProvider';
import { getDashboardFormErrors } from '../../../components/dashboard/common/dashboardFormErrors';
import { ConfirmAction, DashboardPagination } from '../../../components/dashboard/common/DashboardControls';
import { downloadServerCsv, loadCatalogue, newRequestKey, unwrapCommerceRecord, versionOf } from '../../../services/dashboard/commerceHelpers';
import './OrdersPage.css';

const orderStatuses = [
  { label: 'All', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Confirmed', value: 'confirmed' },
  { label: 'Processing', value: 'processing' },
  { label: 'Shipped', value: 'shipped' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Cancelled', value: 'cancelled' },
];

const emptyForm = { customer_name: '', phone: '', address: '', notes: '' };
const emptyItem = { product_id: '', name: '', price: '', quantity: 1 };

function orderRecords(response) {
  const records = Array.isArray(response) ? response : response?.items || response?.results || response?.orders || [];
  return Array.isArray(records) ? records : [];
}

function orderId(order) {
  return String(order.id || order.order_id || '');
}

function orderCustomer(order) {
  return order.customer_name || order.customer?.full_name || order.customer?.name || (typeof order.customer === 'string' ? order.customer : 'Customer');
}

function orderItems(order) {
  if (Array.isArray(order.items)) {
    return order.items.map((item) => `${item.name || item.product_name || 'Item'}${item.quantity ? ` × ${item.quantity}` : ''}`).join(', ');
  }
  return order.items || order.item_summary || order.item || '—';
}

function orderStatus(order) {
  return String(order.status || 'pending').toLowerCase().replaceAll(' ', '_');
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function localDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useDashboardToast();

  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [lines, setLines] = useState([]);
  const [itemDraft, setItemDraft] = useState(emptyItem);
  const [lineError, setLineError] = useState('');
  const [page, setPage] = useState(1);
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [detailForm, setDetailForm] = useState({});
  const [cancelOrder, setCancelOrder] = useState(false);
  const [removeIndex, setRemoveIndex] = useState(null);
  const requestKey = useRef(null);
  const [serverTotal, setServerTotal] = useState(null);

  const requestedStatus = searchParams.get('status') || 'all';
  const activeStatus = orderStatuses.some((item) => item.value === requestedStatus) ? requestedStatus : 'all';
  const query = searchParams.get('q') || '';

  const loadOrders = useCallback(async ({ notify = false } = {}) => {
    setIsLoading(true);
    setLoadError('');
    try {
      const response = await ordersApi.request();
      setOrders(orderRecords(response));
      setServerTotal(response?.total ?? null);
      setSummary(response?.summary || response?.metrics || null);
      if (notify) toast.success('Orders refreshed', 'Latest order records were loaded.');
    } catch (error) {
      const message = error?.message || 'Could not load orders.';
      setLoadError(message);
      if (notify) toast.error('Could not refresh orders', message);
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  useEffect(() => {
    if (!isOpen || !productsApi.isConfigured()) return undefined;
    let active = true;
    loadCatalogue(productsApi, {is_active:true}).then((response) => {
      if (active) setCatalog(response);
    }).catch((error) => {
      if (active) toast.warning('Product catalogue unavailable', error?.message || 'You can still enter custom order items.');
    });
    return () => { active = false; };
  }, [isOpen, toast]);

  const visibleOrders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...orders]
      .filter((order) => activeStatus === 'all' || orderStatus(order) === activeStatus)
      .filter((order) => !needle || orderCustomer(order).toLowerCase().includes(needle) || String(order.phone || order.customer?.phone || '').toLowerCase().includes(needle))
      .sort((a, b) => new Date(b.created_at || b.date || b.order_date || 0) - new Date(a.created_at || a.date || a.order_date || 0));
  }, [orders, activeStatus, query]);

  const pageOrders = visibleOrders.slice((page - 1) * 20, page * 20);
  useEffect(() => setPage(1), [query, activeStatus]);
  useEffect(() => setPage(current => Math.min(current, Math.max(1, Math.ceil(visibleOrders.length / 20)))), [visibleOrders.length]);
  const todayKey = localDateKey(new Date());
  const todayRevenue = summary?.revenue_today ?? summary?.today_revenue ?? orders
    .filter((order) => orderStatus(order) !== "cancelled" && localDateKey(order.created_at || order.date || order.order_date) === todayKey)
    .reduce((total, order) => total + Number(order.total || order.total_amount || order.amount || 0), 0);
  const pendingCount = summary?.pending_count ?? orders.filter((order) => orderStatus(order) === 'pending').length;
  const shippingCount = summary?.shipping_count ?? orders.filter((order) => ['processing', 'shipped'].includes(orderStatus(order))).length;
  const deliveredCount = summary?.delivered_count ?? orders.filter((order) => orderStatus(order) === 'delivered').length;
  const calculatedTotal = lines.reduce((sum, line) => sum + Number(line.price) * Number(line.quantity), 0);

  const updateParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (!value || (key === 'status' && value === 'all')) next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('q');
    next.delete('status');
    setSearchParams(next, { replace: true });
  };

  const openEditor = () => {
    setFieldErrors({});
    setFormError('');
    setLineError('');
    setIsOpen(true);
  };

  const updateForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: '' }));
    setFormError('');
  };

  const addLine = () => {
    const quantity = Number(itemDraft.quantity);
    const price = Number(itemDraft.price);
    if (!itemDraft.name.trim() || itemDraft.price === '' || !Number.isFinite(price) || price < 0 || !Number.isInteger(quantity) || quantity < 1) {
      setLineError('Enter an item name, valid price and whole-number quantity of at least one.');
      toast.warning('Check order item', 'Correct the highlighted order-item fields.');
      return;
    }
    setLines((current) => [...current, { ...itemDraft, name: itemDraft.name.trim(), price, quantity }]);
    setItemDraft(emptyItem);
    setLineError('');
    setFieldErrors((current) => ({ ...current, items: '' }));
  };

  const createOrder = async (event) => {
    event.preventDefault();
    if (isSaving) return;

    const errors = {};
    if (!form.customer_name.trim()) errors.customer_name = 'Customer name is required.';
    if (!form.phone.trim()) errors.phone = 'Phone number is required.';
    if (!form.address.trim()) errors.delivery_address = 'Delivery address is required.';
    if (!lines.length) errors.items = 'Add at least one order item.';
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      toast.warning('Order form needs attention', 'Please correct the fields inside the popup.');
      return;
    }

    setFieldErrors({});
    setFormError('');
    setIsSaving(true);
    const pendingId = toast.loading('Creating order', 'Sending your order to the backend…');

    try {
      const body = {
          customer_name: form.customer_name.trim(),
          phone: form.phone.trim(),
          delivery_address: form.address.trim(),
          items: lines.map(line => line.product_id ? { product_id: line.product_id, quantity: line.quantity } : { name: line.name, quantity: line.quantity, unit_price: line.price }),
          notes: form.notes.trim(),
      };
      const signature = JSON.stringify(body);
      if (requestKey.current?.signature !== signature) requestKey.current = {signature, key: newRequestKey()};
      await ordersApi.request({method:'POST', body:{...body, idempotency_key:requestKey.current.key}});
      requestKey.current = null;
      setForm(emptyForm);
      setLines([]);
      setIsOpen(false);
      toast.update(pendingId, 'success', 'Order created', 'The backend saved your order.');
      await loadOrders();
    } catch (error) {
      const parsed = getDashboardFormErrors(error, { delivery_address: 'delivery_address', items_description: 'items' });
      setFieldErrors(parsed.fields);
      setFormError(parsed.summary);
      toast.update(pendingId, 'error', 'Order could not be saved', 'Review the details in the order popup.');
    } finally {
      setIsSaving(false);
    }
  };

  const openDetails = async (order) => {
    setDetailError('');
    try {
      const response = await ordersApi.request({id:orderId(order)});
      const data = unwrapCommerceRecord(response,'order');
      const detail = {...data, allowed_transitions: response.allowed_transitions ?? data.allowed_transitions ?? []};
      setDetails(detail);
      setDetailForm({notes:detail.notes ?? '', delivery_address:detail.delivery_address ?? '', status:orderStatus(detail)});
    } catch (error) { toast.error('Order details unavailable',error.message); }
  };
  const saveDetails = async () => {
    if (!details || statusUpdatingId) return;
    setStatusUpdatingId(orderId(details)); setDetailError('');
    try {
      const body = {expected_version:versionOf(details), notes:detailForm.notes, delivery_address:detailForm.delivery_address};
      if (detailForm.status !== orderStatus(details)) body.status = detailForm.status;
      await ordersApi.request({method:'PATCH',id:orderId(details),body});
      setDetails(null); setCancelOrder(false); toast.success('Order updated'); await loadOrders();
    } catch (error) { setDetailError(error.message); toast.error('Order update failed',error.message); }
    finally {setStatusUpdatingId('');}
  };
  const orderTotal = (order) => {
    const value = order.total ?? order.total_amount ?? order.amount;
    return value == null || value === '' ? '—' : `${order.currency || ''} ${Number(value).toLocaleString()}`;
  };
  const statusLabel = (value) => orderStatuses.find((item) => item.value === value)?.label || value;
  const exportOrders = async () => {
    try { downloadServerCsv(await ordersApi.request({action:'export',csv:true}), 'bellbee-orders.csv'); toast.success('Orders exported'); }
    catch(error) { toast.error('Export failed',error.message); }
  };

  return (
    <div className="bb-orders-premium">
      <PageHeader
        eyebrow="YOUR BUSINESS SALES"
        title="Orders"
        description="Follow every sale from the first request to delivery."
        actions={<>
          <button type="button" className="dp-secondary-button" onClick={() => loadOrders({ notify: true })} disabled={isLoading}><RefreshCw size={15} /> Refresh</button>
          <button type="button" className="dp-secondary-button" onClick={exportOrders} disabled={isLoading}><Download size={14} /> Export all</button>
          <button type="button" className="dp-primary-button" onClick={openEditor}><Plus size={15} /> Create Order</button>
        </>}
      />
      {loadError && <div className="dp-inline-notice dp-api-error" role="alert">{loadError}</div>}
      <StatGrid columns={4}>
        <StatCard label="Revenue Today" value={isLoading || (serverTotal > orders.length && summary?.revenue_today == null && summary?.today_revenue == null) ? '—' : `${summary?.currency || orders[0]?.currency || ''} ${Number(todayRevenue || 0).toLocaleString()}`} icon={ShoppingBag} />
        <StatCard label="Pending" value={isLoading || (serverTotal > orders.length && summary?.pending_count == null) ? '—' : Number(pendingCount || 0)} icon={Clock3} accent="yellow" />
        <StatCard label="Shipping" value={isLoading || (serverTotal > orders.length && summary?.shipping_count == null) ? '—' : Number(shippingCount || 0)} icon={Truck} accent="lavender" />
        <StatCard label="Delivered" value={isLoading || (serverTotal > orders.length && summary?.delivered_count == null) ? '—' : Number(deliveredCount || 0)} icon={CheckCircle2} accent="green" />
      </StatGrid>
      <Panel className="dp-orders-panel">
        <div className="bb-orders-section-heading"><div><span>ORDER ACTIVITY</span><h2>Latest customer orders</h2></div><span>{visibleOrders.length} orders</span></div>
        <label className="dp-search-input dp-orders-search"><Search size={16} /><input type="search" value={query} onChange={(event) => updateParam('q', event.target.value)} placeholder="Search customer name or phone…" /></label>
        <Tabs items={orderStatuses.map((item) => item.label)} active={statusLabel(activeStatus)} onChange={(label) => updateParam('status', orderStatuses.find((item) => item.label === label)?.value || 'all')} />
        {serverTotal != null && serverTotal > orders.length && <p className="dp-form-note">Showing {orders.length} returned records of {serverTotal}. Server list pagination parameters were not supplied in the API guide.</p>}
        {isLoading && !orders.length ? <div className="dp-api-empty-state">Loading orders…</div> : visibleOrders.length ? (
          <div className="bb-orders-table-scroll"><div className="dp-data-list dp-orders-table">
            <div className="dp-data-list-heading"><span>Customer</span><span>Items</span><span>Total</span><span>Status</span><span>Date</span><span>Actions</span></div>
            {pageOrders.map((order) => {
              const id = orderId(order);
              const status = orderStatus(order);
              return (
                <div className="dp-data-list-row" key={id}>
                  <div><strong>{orderCustomer(order)}</strong><small>{order.phone || order.customer?.phone || ''}</small></div>
                  <span>{orderItems(order)}</span>
                  <strong>{orderTotal(order)}</strong>
                  <span className={`dp-status-pill ${status === 'delivered' ? 'success' : status === 'cancelled' ? 'danger' : status === 'shipped' ? 'info' : 'warning'}`}>{statusLabel(status)}</span>
                  <time>{formatDate(order.created_at || order.date || order.order_date)}</time>
                  <button type="button" className="dp-text-button" disabled={!id} onClick={() => openDetails(order)}>View / Update</button>
                </div>
              );
            })}
          </div></div>
        ) : loadError ? <div className="dp-api-empty-state"><ShoppingBag size={22} /><strong>Orders couldn't be loaded</strong><p>Check your connection and refresh.</p></div>
          : query || activeStatus !== 'all' ? <EmptyState icon={Search} title="No matching orders" description="Try changing the search or status filter." buttonText="Clear filters" onAction={clearFilters} />
            : <EmptyState icon={ShoppingBag} title="No orders yet" description="Orders placed in chat will appear here. You can also create one manually." buttonText="Add order" onAction={openEditor} />}
        <DashboardPagination page={page} total={visibleOrders.length} onChange={setPage} disabled={isLoading} />
      </Panel>
      {details && <Modal title={`Order ${details.order_number || orderId(details)}`} error={detailError} onClose={() => !statusUpdatingId && setDetails(null)} footer={<><button type="button" className="dp-secondary-button" disabled={!!statusUpdatingId} onClick={() => setDetails(null)}>Close</button><button type="button" className="dp-primary-button" disabled={!!statusUpdatingId} onClick={() => detailForm.status === 'cancelled' && orderStatus(details) !== 'cancelled' ? setCancelOrder(true) : saveDetails()}>Save changes</button></>}>
        <p>{orderCustomer(details)} · {details.phone || '—'}</p><p>{orderItems(details)}</p><p>Total: {orderTotal(details)}</p>
        <FormField label="Delivery address"><FieldTextarea value={detailForm.delivery_address} onChange={e => setDetailForm(f=>({...f,delivery_address:e.target.value}))} /></FormField>
        <FormField label="Notes"><FieldTextarea value={detailForm.notes} onChange={e => setDetailForm(f=>({...f,notes:e.target.value}))} /></FormField>
        <FormField label="Status"><select value={detailForm.status} onChange={e => setDetailForm(f=>({...f,status:e.target.value}))}>{[...new Set([orderStatus(details), ...(Array.isArray(details.allowed_transitions) ? details.allowed_transitions.filter(v=>typeof v==='string') : [])])].map(v=><option key={v} value={v}>{statusLabel(v)}</option>)}</select></FormField>
      </Modal>}
      {cancelOrder && <ConfirmAction title="Cancel order?" description="Unfulfilled stock will be restored by the backend." busy={!!statusUpdatingId} error={detailError} onClose={()=>setCancelOrder(false)} onConfirm={saveDetails} />}
      {removeIndex !== null && <ConfirmAction title="Remove item?" onClose={()=>setRemoveIndex(null)} onConfirm={()=>{setLines(items=>items.filter((_,i)=>i!==removeIndex));setRemoveIndex(null);}} />}

      {isOpen && (
        <Modal title="Create order" description="Add an order to your business records." error={formError} onClose={() => { if (!isSaving) setIsOpen(false); }} footer={<>
          <button type="button" className="dp-secondary-button" onClick={() => setIsOpen(false)} disabled={isSaving}>Cancel</button>
          <button type="submit" form="order-form" className="dp-primary-button" disabled={isSaving}>{isSaving ? 'Saving…' : 'Create order'} <Plus size={14} /></button>
        </>}>
          <form id="order-form" className="dp-form-grid" noValidate onSubmit={createOrder}>
            <FormField label="Customer name" error={fieldErrors.customer_name}><FieldInput required value={form.customer_name} aria-invalid={Boolean(fieldErrors.customer_name)} onChange={(event) => updateForm('customer_name', event.target.value)} /></FormField>
            <FormField label="Phone number" error={fieldErrors.phone}><FieldInput required value={form.phone} aria-invalid={Boolean(fieldErrors.phone)} onChange={(event) => updateForm('phone', event.target.value)} /></FormField>
            <FormField label="Delivery address" className="dp-form-full" error={fieldErrors.delivery_address}><FieldTextarea required rows={2} value={form.address} aria-invalid={Boolean(fieldErrors.delivery_address)} onChange={(event) => updateForm('address', event.target.value)} /></FormField>
            <div className="dp-form-full dp-order-line-builder">
              <strong>Order items</strong>
              {catalog.length > 0 && (
                <FormField label="Search catalogue / choose a product"><FieldInput list="order-catalog-options" value={itemDraft.name} placeholder="Choose a product or type custom item" onChange={(event) => {
                  const name = event.target.value;
                  const match = catalog.find((product) => product.name === name);
                  setItemDraft((current) => ({ ...current, name, product_id: match ? String(match.id || match.product_id) : '', price: match?.price != null ? String(match.price) : "" }));
                }} /><datalist id="order-catalog-options">{catalog.map((product) => <option key={product.id || product.product_id} value={product.name} />)}</datalist></FormField>
              )}
              <div className="dp-order-item-grid">
                <FormField label="Custom item / product name"><FieldInput value={itemDraft.name} placeholder="Item name" onChange={(event) => { setItemDraft((current) => ({ ...current, name: event.target.value, product_id: '' })); setLineError(''); }} /></FormField>
                <FormField label="Unit price (workspace currency)"><FieldInput type="number" min="0" step="0.01" value={itemDraft.price} disabled={!!itemDraft.product_id} onChange={(event) => { setItemDraft((current) => ({ ...current, price: event.target.value })); setLineError(''); }} /></FormField>
                <FormField label="Quantity"><FieldInput type="number" min="1" step="1" value={itemDraft.quantity} onChange={(event) => { setItemDraft((current) => ({ ...current, quantity: event.target.value })); setLineError(''); }} /></FormField>
                <button type="button" className="dp-secondary-button" onClick={addLine}><Plus size={14} /> Add item</button>
              </div>
              {(lineError || fieldErrors.items) && <small className="dp-field-error" role="alert">{lineError || fieldErrors.items}</small>}
              {lines.map((line, index) => <div className="dp-order-item-row" key={`${line.name}-${index}`}><span>{line.name} × {line.quantity}</span><strong>{(line.price * line.quantity).toLocaleString()}</strong><button type="button" className="dp-text-button" onClick={() => setRemoveIndex(index)}>Remove</button></div>)}
            </div>
            <div className="dp-form-full dp-order-calculated-total"><strong>Estimated total (server confirms price)</strong><strong>{calculatedTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div>
            <FormField label="Notes" error={fieldErrors.notes}><FieldInput value={form.notes} onChange={(event) => updateForm('notes', event.target.value)} /></FormField>
          </form>
        </Modal>
      )}
    </div>
  );
}