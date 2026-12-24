"use client";

import { dueSchema, FEE_UPLOAD_HEAD, formatTaka, parseFeePayments } from "@cop/contracts";
import { FileUp } from "lucide-react";
import { Loaded } from "@/components/app-ui";
import { useRegister } from "@/components/fees";
import { useOrganization } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { lineFailure, RequestUpload } from "@/components/upload";
import { callPage } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { spread } from "@/lib/fees";

export const UploadPayments = () => <PanelButton label="Upload payments" title="Upload payments from a file" icon={FileUp} size="default" wide><Payments /></PanelButton>;

function Payments() {
  const { organization } = useOrganization();
  const today = todayIn(organization.timezone);
  return (
    <Loaded query={useRegister()}>
      {(people) => (
        <RequestUpload
          about="Fees that members already paid. The money goes on a member's oldest unpaid fees first."
          head={FEE_UPLOAD_HEAD}
          sample={[`${people[0]?.memberNo ?? "1"},"${(people[0]?.name ?? "Rahim Uddin").replaceAll('"', '""')}",500,${today},bKash,TRX-1001`]}
          name="fee-payments"
          path="/dues/payments"
          parse={(file) => parseFeePayments(file, today, people)}
          toBody={async ({ personId, personName, amount, date, method, reference }) => {
            // Asked again for each line, because an earlier line can be for the same person.
            const { items } = await callPage(`/organizations/${organization.id}/dues?status=unpaid&personId=${encodeURIComponent(personId)}`, dueSchema, null);
            const parts = spread(BigInt(amount), items);
            const placed = [...parts.values()].reduce((sum, part) => sum + part, 0n);
            if (placed === 0n) throw lineFailure(`${personName} has no unpaid fee left that this could pay. Check that this payment was not sent before.`);
            if (placed < BigInt(amount)) throw lineFailure(`${personName} owes only ৳${formatTaka(placed.toString())} that no other payment covers. Charge the fee first, or correct the amount.`);
            return { personId, receivedOn: date, method, reference, lines: [...parts].map(([dueId, part]) => ({ dueId, amount: part.toString() })) };
          }}
        />
      )}
    </Loaded>
  );
}
