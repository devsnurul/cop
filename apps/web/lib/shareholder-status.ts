export const SHAREHOLDER_STATUS = {
  active: { label: "Active", variant: "success" },
  pending: { label: "Waiting for approval", variant: "warning" },
  rejected: { label: "Not approved", variant: "outline" },
} as const;
