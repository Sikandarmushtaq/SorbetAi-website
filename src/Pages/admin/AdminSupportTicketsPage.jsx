import AdminSupportSuggestionModule from './AdminSupportSuggestionModule';
import { adminSupportTicketsApi } from '../../services/admin/adminSupportTickets.api';
export default function AdminSupportTicketsPage() {
  return <AdminSupportSuggestionModule api={adminSupportTicketsApi} kind="tickets" />;
}