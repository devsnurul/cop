"use client";

import { ENTRY_UPLOAD_HEAD, fundSchema, parseEntries, type Account } from "@cop/contracts";
import { FileUp } from "lucide-react";
import { z } from "zod";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { RequestUpload } from "@/components/upload";
import { todayIn } from "@/lib/dates";

export const UploadEntries = ({ accounts }: { accounts: Account[] }) => <PanelButton label="Upload entries" title="Upload entries from a file" icon={FileUp} size="default" wide><Entries accounts={accounts} /></PanelButton>;

function Entries({ accounts }: { accounts: Account[] }) {
  const { organization, can } = useOrganization();
  const today = todayIn(organization.timezone);
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  if (funds.isLoading) return <p role="status" className="text-sm">Loading…</p>;
  const usable = accounts.filter((a) => !a.control);
  const [from, to] = [usable.find((a) => a.type === "asset"), usable.find((a) => a.type === "expense")];
  return (
    <RequestUpload
      about="Give all lines of one entry the same entry number. Its debits and credits must be equal. Leave the fund empty for the organization itself."
      head={ENTRY_UPLOAD_HEAD}
      sample={[`1,${today},"${(to?.name ?? "Office rent").replaceAll('"', '""')}",,${to?.code ?? ""},5000,`, `1,,,,${from?.code ?? ""},,5000`]}
      name="accounting-entries"
      path="/accounting/entries"
      unit={["entry", "entries"]}
      because="an entry with the same date, description and total is already here. If that is another one, change its description."
      parse={(file) => parseEntries(file, accounts, funds.data ?? [])}
      toBody={({ date, description, lines }) => ({ date, description, lines })}
    />
  );
}
