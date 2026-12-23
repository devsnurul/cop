import type { Permission } from "@cop/contracts";

/** "approval_policy.create" becomes "Approval policy: create". */
export const permissionName = (permission: Permission) => {
  const [subject = "", action = ""] = permission.replaceAll("_", " ").split(".");
  return `${subject.charAt(0).toUpperCase()}${subject.slice(1)}: ${action}`;
};
