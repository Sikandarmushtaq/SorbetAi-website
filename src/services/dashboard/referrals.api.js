import { createResourceApi } from "../apiClient";

const resource = createResourceApi("referrals");
const headersFor = (workspaceId) =>
  workspaceId ? { "X-Workspace-Id": workspaceId } : {};
export const referralsApi = {
  ...resource,
  overview: (workspaceId, signal) =>
    resource.request({ headers: headersFor(workspaceId), signal }),
  signups: (workspaceId, signal) =>
    resource.request({
      action: "signups",
      headers: headersFor(workspaceId),
      signal,
    }),
  apply: (workspaceId, code) =>
    resource.request({
      method: "POST",
      action: "apply",
      headers: headersFor(workspaceId),
      body: { referral_code: code },
    }),
};
