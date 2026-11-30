import AdminSupportSuggestionModule from './AdminSupportSuggestionModule';
import { adminSuggestionsApi } from '../../services/admin/adminSuggestions.api';
export default function AdminSuggestionsPage() {
  return <AdminSupportSuggestionModule api={adminSuggestionsApi} kind="suggestions" />;
}