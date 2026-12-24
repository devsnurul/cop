import { PERMISSIONS, type Permission } from "@cop/contracts";
import { groupBy } from "@/lib/utils";

const parts = (permission: Permission) => {
  const [subject = "", action = ""] = permission.replaceAll("_", " ").split(".");
  return { subject: `${subject.charAt(0).toUpperCase()}${subject.slice(1)}`, action };
};

/** "approval_policy.create" becomes "Approval policy: create". */
export const permissionName = (permission: Permission) => {
  const { subject, action } = parts(permission);
  return `${subject}: ${action}`;
};

/** Every permission under its subject: "Fund" has read, create, update and approve. */
export const PERMISSION_GROUPS = groupBy(PERMISSIONS, (p) => parts(p).subject).map(([subject, permissions]) => ({ subject, permissions: permissions.map((permission) => ({ permission, action: parts(permission).action })) }));
