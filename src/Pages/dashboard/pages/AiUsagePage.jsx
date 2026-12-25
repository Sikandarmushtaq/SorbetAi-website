import { useNotifications } from '../../../context/NotificationContext';
import { aiUsageApi } from '../../../services/dashboard/ai-usage.api';
import AiUsageReport from '../../../components/dashboard/common/AiUsageReport';
import { PageHeader, Panel } from '../../../components/dashboard/common/DashboardUI';

export default function AiUsagePage() {
  const { canViewAiUsage, roleLoading, usageRoleError, reloadWorkspaceRole } = useNotifications();
  if (roleLoading || !canViewAiUsage) return <div>
    <PageHeader title="AI Usage" description="Your AI assistant's activity." />
    <Panel>{roleLoading ? <p role="status">Checking workspace access…</p> : usageRoleError ? <div role="alert"><p>Unable to verify workspace access. {usageRoleError}</p><button type="button" className="dp-primary-button" onClick={reloadWorkspaceRole}>Retry</button></div> : <p>Your workspace access does not include AI usage.</p>}</Panel>
  </div>;
  return <AiUsageReport api={aiUsageApi} />;
}