import './DashboardHome.css';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Bot,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock3,
  CreditCard,
  Gift,
  MessageCircle,
  Package,
  ShoppingBag,
  Users,
  Zap,
} from 'lucide-react';

import { useAuth } from '../../../context/AuthContext';
import {
  dashboardOverviewApi,
  getDashboardWorkspace,
} from '../../../services/dashboard/dashboard-overview.api.js';
import {
  StatCard,
  StatGrid,
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

const STEP_ROUTES = Object.freeze({
  complete_profile: '/dashboard/profile',
  ai_brain_setup: '/dashboard/brain?tab=setup',
  free_plan_started: '/dashboard/billing',
  ai_assistant_tested: '/dashboard/brain?tab=test-ai',
  whatsapp_connected: '/dashboard/whatsapp',
});

const STATS = [
  { label: 'Total chats', key: 'total_chats', icon: MessageCircle },
  { label: 'Customers', key: 'total_customers', icon: Users, accent: 'lavender' },
  { label: 'Orders', key: 'total_orders', icon: ShoppingBag, accent: 'yellow' },
  { label: 'Appointments', key: 'total_appointments', icon: CalendarDays, accent: 'green' },
];

function membershipWorkspaceId(member) {
  return member?.workspace_id || member?.workspace?.id || member?.id;
}

function selectedWorkspaceId(user) {
  return user?.selected_workspace_id ||
    user?.active_workspace_id ||
    user?.current_workspace_id ||
    user?.current_workspace?.id ||
    '';
}

function workspaceScopeKey(user) {
  const current = selectedWorkspaceId(user);
  const memberships = Array.isArray(user?.workspaces)
    ? user.workspaces.map(item => `${membershipWorkspaceId(item) || ''}:${item?.role || ''}`).sort().join(',')
    : '';
  return JSON.stringify([user?.id || '', current, memberships]);
}

function canUpdateWorkspace(workspace, user) {
  if (!workspace?.id) return false;
  const info = workspace.context;
  const record = info?.workspace || info;
  const membership = Array.isArray(user?.workspaces)
    ? user.workspaces.find(item => membershipWorkspaceId(item) === workspace.id)
    : null;
  const currentId = selectedWorkspaceId(user);
  const role = String(
    info?.my_role ||
    record?.my_role ||
    info?.membership?.role ||
    membership?.role ||
    info?.role ||
    record?.role ||
    (currentId === workspace.id ? user?.workspace_role || user?.current_workspace?.role : '') ||
    ''
  ).toLowerCase();
  const permissions = info?.permissions ?? record?.permissions ?? membership?.permissions;
  // Unknown roles fail closed; never expose dismiss to an agent.
  if (!['owner', 'admin'].includes(role)) return false;
  return !Array.isArray(permissions) || permissions.includes('workspace:update');
}

function firstName(user) {
  const person = user?.profile || user?.user || user || {};
  return String(person.first_name || person.full_name || person.name || '')
    .trim().split(/\s+/)[0] || '';
}

function dashboardError(error) {
  const code = String(error?.code || '');
  if (error?.status === 401 || code.startsWith('AUTH_')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (code.startsWith('WORKSPACE_')) {
    return 'Your workspace is unavailable or access has changed. Check your current workspace and retry.';
  }
  if (code === 'INSUFFICIENT_PERMISSIONS' || error?.status === 403) {
    return 'You do not have permission to perform this action.';
  }
  if (code === 'VALIDATION_422' || code === 'DASHBOARD_404_UNKNOWN_STEP') {
    return 'The setup step is no longer available. Refresh the dashboard and try again.';
  }
  if (error?.status >= 500) {
    return 'The dashboard service is temporarily unavailable. Please retry or contact support.';
  }
  return error?.message || 'Unable to load your dashboard. Please retry.';
}

function displayStat(value) {
  return typeof value === 'number' ? value.toLocaleString() : '—';
}

function formatMinutes(minutes) {
  return `${minutes} min`;
}

export default function DashboardHome() {
  const { user } = useAuth();

  // The existing shell remounts this page on route changes. A changed
  // workspace identity in AuthContext must also reset all local dashboard data.
  return <DashboardHomeContent key={workspaceScopeKey(user)} user={user} />;
}

function DashboardHomeContent({ user }) {
  const navigate = useNavigate();
  const { Notice, showNotice } = useNotice();
  const selectedId = selectedWorkspaceId(user);

  const [snapshot, setSnapshot] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isSavingStep, setIsSavingStep] = useState(false);
  const [dismissForbiddenWorkspace, setDismissForbiddenWorkspace] = useState('');

  const active = useRef(false);
  const readController = useRef(null);
  const mutationController = useRef(null);

  const loadDashboard = useCallback(async () => {
    // Ignore late responses from the previous refresh or unmounted page.
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    const current = () => active.current && !controller.signal.aborted &&
      readController.current === controller;

    if (!current()) return;
    setIsLoading(true);
    setLoadError('');

    let workspaceVerified = false;
    try {
      const workspace = await getDashboardWorkspace(controller.signal, selectedId);
      if (!current()) return;
      workspaceVerified = true;

      // Never display previous workspace data once a different workspace is found.
      setSnapshot(previous => previous?.workspace?.id === workspace.id ? previous : null);

      const data = await dashboardOverviewApi.get(workspace.id, controller.signal);
      if (current()) setSnapshot({ workspace, data });
    } catch (error) {
      if (!current()) return;
      if (!workspaceVerified || error?.status === 401 || error?.status === 403 ||
          String(error?.code || '').startsWith('WORKSPACE_')) {
        setSnapshot(null);
      }
      setLoadError(dashboardError(error));
    } finally {
      if (current()) {
        readController.current = null;
        setIsLoading(false);
      }
    }
  }, [selectedId]);

  useEffect(() => {
    active.current = true;
    loadDashboard();

    // Profile, AI Brain, Test AI and WhatsApp are separate existing routes.
    // Returning to home remounts it and refetches. Also refresh after a
    // completed visit in another tab, without a polling loop.
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' &&
          !readController.current && !mutationController.current) {
        loadDashboard();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active.current = false;
      readController.current?.abort();
      mutationController.current?.abort();
      readController.current = null;
      mutationController.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [loadDashboard]);

  const dashboard = snapshot?.data;
  const workspace = snapshot?.workspace;
  const setup = dashboard?.setup;
  const steps = (setup?.steps || []).filter(step => step.available !== false);
  const firstAvailableIncomplete = steps.find(step => !step.fulfilled);
  const nextStep = firstAvailableIncomplete
    ? (setup?.next_step?.key === firstAvailableIncomplete.key ? setup.next_step : firstAvailableIncomplete)
    : null;
  const nextStepStatus = nextStep
    ? steps.find(step => step.key === nextStep.key)
    : null;

  // The 2x2 grid always contains steps 2–5, not a rotating list.
  const otherSteps = steps.filter(step => step.key !== nextStep?.key);
  const progressLabel = setup
    ? `${setup.available_completed_count ?? setup.completed_count} of ${setup.available_count ?? setup.total_count} complete`
    : '';
  const estimatedMinutes = steps.reduce((total, step) => total + step.estimated_minutes, 0);

  const canDismiss = Boolean(
    canUpdateWorkspace(workspace, user) &&
    dismissForbiddenWorkspace !== workspace?.id &&
    nextStepStatus &&
    !nextStepStatus.completed &&
    !nextStepStatus.fulfilled
  );
  const busy = isLoading || isSavingStep;
  const actionsDisabled = busy || Boolean(loadError);
  const name = firstName(user);
  const welcomeText = name
    ? `Welcome to Bellbee, ${name}. Let's get your AI ready.`
    : "Welcome to Bellbee. Let's get your AI ready.";

  function openStep(step) {
    if (actionsDisabled || !step || !STEP_ROUTES[step.key]) return;
    navigate(STEP_ROUTES[step.key]);
  }

  async function markStepComplete() {
    if (!canDismiss || !nextStep || !workspace?.id ||
        actionsDisabled || mutationController.current || readController.current) return;

    const controller = new AbortController();
    mutationController.current = controller;
    const isCurrent = () => active.current && !controller.signal.aborted &&
      mutationController.current === controller;

    setIsSavingStep(true);
    try {
      // Backend owns completion. POST dismiss, then GET the updated dashboard.
      await dashboardOverviewApi.dismiss(workspace.id, nextStep.key, controller.signal);
      if (!isCurrent()) return;
      showNotice('Setup step marked complete.');
      await loadDashboard();
    } catch (error) {
      if (!isCurrent()) return;

      if (error?.code === 'DASHBOARD_409_STEP_NOT_DISMISSIBLE') {
        showNotice('This step is already complete.');
        await loadDashboard();
      } else if (error?.code === 'INSUFFICIENT_PERMISSIONS' ||
                 (error?.status === 403 && !String(error?.code || '').startsWith('WORKSPACE_'))) {
        setDismissForbiddenWorkspace(workspace.id);
        showNotice('You do not have permission to mark this step complete.', 'error');
      } else {
        showNotice(dashboardError(error), 'error');
        if (error?.status === 401 || error?.status === 403 ||
            error?.status === 404 || error?.status === 422) {
          await loadDashboard();
        }
      }
    } finally {
      if (isCurrent()) {
        mutationController.current = null;
        setIsSavingStep(false);
      }
    }
  }

  if (isLoading && !snapshot) return <DashboardHomeSkeleton />;

  return (
    <div className="dp-dashboard-home">
      <header className="dp-home-page-heading">
        <h1>Dashboard</h1>
        <p>{welcomeText}</p>
      </header>

      {Notice}

      {loadError && (
        <div className="dp-inline-notice dp-api-error" role="alert">
          <span>{loadError}</span>
          <button
            type="button"
            className="dp-home-neutral-button"
            onClick={loadDashboard}
            disabled={busy}
          >
            Retry
          </button>
        </div>
      )}

      {/* Keep the existing layout, theme, progress segments and checklist. */}
      {setup && (
        <section className="dp-onboarding-card" aria-busy={busy}>
          <div className="dp-onboarding-top">
            <h2>Get started</h2>
            <div className="dp-onboarding-top-actions">
              <span>{isLoading ? 'Refreshing...' : progressLabel}</span>
              <button
                type="button"
                className="dp-onboarding-collapse-button"
                onClick={() => setIsCollapsed(current => !current)}
                aria-label={isCollapsed ? 'Expand setup checklist' : 'Collapse setup checklist'}
                aria-expanded={!isCollapsed}
              >
                {isCollapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
              </button>
            </div>
          </div>

          <div className="dp-progress-segments" aria-label={progressLabel}>
            {steps.map(step => (
              <span key={step.key} className={step.fulfilled ? 'complete' : ''} />
            ))}
          </div>

          {!isCollapsed && (
            <div className="dp-onboarding-content">
              {!nextStep ? (
                <div className="dp-setup-finished">
                  <CheckCircle2 size={22} />
                  <div>
                    <strong>You're all set!</strong>
                    <p>All available setup steps are complete or marked complete.</p>
                  </div>
                </div>
              ) : nextStep && (
                <>
                  <div className="dp-next-step-card">
                    <div className="dp-next-step-main">
                      <span className="dp-next-step-icon">
                        <BookOpen size={21} />
                      </span>
                      <div className="dp-next-step-copy">
                        <span className="dp-next-step-kicker">NEXT STEP</span>
                        <h3>{nextStep.title}</h3>
                        <p>{nextStep.description}</p>
                      </div>
                    </div>

                    <div className="dp-next-step-actions">
                      <button
                        type="button"
                        className="dp-primary-button"
                        onClick={() => openStep(nextStep)}
                        disabled={actionsDisabled}
                      >
                        Continue
                      </button>
                      <span className="dp-next-step-time">
                        {formatMinutes(nextStep.estimated_minutes)}
                      </span>
                      {canDismiss && (
                        <button
                          type="button"
                          className="dp-next-step-skip"
                          onClick={markStepComplete}
                          disabled={actionsDisabled}
                        >
                          {isSavingStep ? 'Saving...' : "Don't need this? Mark as complete"}
                        </button>
                      )}
                    </div>
                  </div>

                  {nextStep.key === 'complete_profile' && !loadError && (
                    <div className="dp-opening-hours-confirmation">
                      <span className="dp-hours-small-label">Your opening hours</span>
                      <p className="dp-hours-summary">
                        Review or update your business hours in AI Brain to finish your profile setup.
                      </p>
                      <div className="dp-opening-hours-actions">
                        <button
                          type="button"
                          className="dp-home-link-button"
                          onClick={() => navigate('/dashboard/brain?tab=hours-staff')}
                          disabled={actionsDisabled}
                        >
                          View opening hours
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="dp-setup-list">
                    {otherSteps.map(step => (
                      <button
                        type="button"
                        key={step.key}
                        className={`dp-setup-step ${step.fulfilled ? 'completed' : ''}`}
                        onClick={() => openStep(step)}
                        disabled={step.fulfilled || actionsDisabled}
                      >
                        <span className="dp-step-status">
                          {step.fulfilled ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                        </span>
                        <span className="dp-step-content">
                          <strong>{step.title}</strong>
                        </span>
                        <span className="dp-step-time">
                          {step.fulfilled
                            ? (step.completed ? 'Done' : 'Skipped')
                            : formatMinutes(step.estimated_minutes)}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="dp-onboarding-footer">
                    <span>
                      <Zap size={13} />
                      Setup takes approximately {estimatedMinutes} minutes
                    </span>
                    <button
                      type="button"
                      className="dp-home-help-link"
                      onClick={() => navigate('/dashboard/support')}
                    >
                      Prefer a hand? Get setup help
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Existing marketing banner is not a dashboard response field. */}
      <section className="dp-early-bird-banner">
        <span className="dp-early-bird-icon"><Gift size={22} /></span>
        <div className="dp-early-bird-copy">
          <h2>Unlock your early-bird price</h2>
          <p>
            49% off Bellbee AI, locked for 2 years.
            It unlocks the moment Bellbee AI replies to your first real customer.
          </p>
        </div>
      </section>

      <section className="dp-home-activity-section" aria-busy={isLoading}>
        <div className="dp-home-section-heading">
          <div>
            <h2>Your business activity</h2>
            <p>A quick overview of your business.</p>
          </div>
        </div>
        <StatGrid columns={4}>
          {STATS.map(item => (
            <StatCard
              key={item.key}
              label={item.label}
              value={displayStat(dashboard?.activity?.[item.key])}
              icon={item.icon}
              accent={item.accent}
            />
          ))}
        </StatGrid>
      </section>

      <section className="dp-home-quick-links">
        <button type="button" onClick={() => navigate('/dashboard/products')}>
          <Package size={16} /> Add a product <ArrowRight size={14} />
        </button>
        <button type="button" onClick={() => navigate('/dashboard/brain?tab=setup')}>
          <Bot size={16} /> Configure AI <ArrowRight size={14} />
        </button>
        <button type="button" onClick={() => navigate('/dashboard/billing')}>
          <CreditCard size={16} /> View plan <ArrowRight size={14} />
        </button>
        <button type="button" onClick={() => navigate('/dashboard/appointments')}>
          <Clock3 size={16} /> Manage bookings <ArrowRight size={14} />
        </button>
      </section>
    </div>
  );
}

function DashboardHomeSkeleton() {
  return (
    <div className="dp-dashboard-home dp-home-skeleton" role="status" aria-label="Loading dashboard">
      <div className="dp-home-skeleton-line" style={{ width: '180px', height: '30px' }} />
      <div className="dp-home-skeleton-line" style={{ width: '240px' }} />
      <div className="dp-home-skeleton-panel">
        <div className="dp-home-skeleton-line" style={{ width: '35%', height: '18px' }} />
        <div className="dp-home-skeleton-line" style={{ width: '80%' }} />
        <div className="dp-home-skeleton-line" style={{ width: '60%' }} />
      </div>
      <div className="dp-home-skeleton-stats">
        {[0, 1, 2, 3].map(index => (
          <div className="dp-home-skeleton-panel" key={index}>
            <div className="dp-home-skeleton-line" style={{ width: '65%' }} />
            <div className="dp-home-skeleton-line" style={{ width: '50%', height: '24px' }} />
          </div>
        ))}
      </div>
      <span className="dp-sr-only">Loading dashboard data</span>
    </div>
  );
}