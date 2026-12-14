import { adminAiUsageApi } from '../../services/admin/adminAiUsage.api';
import AiUsageReport from '../../components/dashboard/common/AiUsageReport';

// AdminRoutes already enforces the platform superadmin session.
export default function AdminAiUsagePage() {
  return <AiUsageReport api={adminAiUsageApi} admin />;
}