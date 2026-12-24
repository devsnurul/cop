"use client";

import { CAPITAL_CODE, fundSchema, investmentSchema, OPENING_UPLOAD_HEAD, parseOpening, shareholderSchema, type Account } from "@cop/contracts";
import { BookUp } from "lucide-react";
import { z } from "zod";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { RequestUpload } from "@/components/upload";
import { todayIn } from "@/lib/dates";

export const OpeningBalances = ({ accounts }: { accounts: Account[] }) => <PanelButton label="Bring in old books" title="Bring in the balances of your old books" icon={BookUp} size="default" wide><Balances accounts={accounts} /></PanelButton>;

const cell = (text: string) => `"${text.replaceAll('"', '""')}"`;

function Balances({ accounts }: { accounts: Account[] }) {
  const { organization, can } = useOrganization();
  const investing = organization.features.includes("investing");
  const today = todayIn(organization.timezone);
  const funds = useOrgQuery("/funds", z.array(fundSchema), investing && can("fund.read"));
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema), investing && can("shareholder.read"));
  const investments = useOrgQuery("/investments", z.array(investmentSchema), investing && can("investment.read"));
  if ([funds, shareholders, investments].some((q) => q.isLoading)) return <p role="status" className="text-sm">Loading…</p>;
  if ([funds, shareholders, investments].some((q) => q.isError)) return <p role="alert" className="text-destructive text-sm">The funds and shareholders could not be loaded. Close this and try again.</p>;
  const people = (shareholders.data ?? []).filter((s) => s.status === "active").map((s) => ({ id: s.id, name: s.legalName }));
  const [fund, owner] = [funds.data?.[0], people[0]];
  return (
    <>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        {investing && <li>First add your shareholders, funds and investments here.</li>}
        <li>Choose the last day of your old books. An accounting period must cover it.</li>
        <li>Write down what every account held at the end of that day. Do not enter older payments again.</li>
      </ol>
      <RequestUpload
        about={`${investing ? "Lines with the same fund belong together. Leave the fund empty for the organization itself. Units are only needed if people own different parts than their capital says. " : ""}Debits and credits must be equal.`}
        head={OPENING_UPLOAD_HEAD}
        sample={[
          ...(fund && owner ? [`${cell(fund.name)},${today},1010,,,,100000,`, `${cell(fund.name)},,${CAPITAL_CODE},${cell(owner.name)},,${fund.ownershipMode === "fixed" ? "1000" : ""},,80000`, `${cell(fund.name)},,3100,,,,,20000`] : []),
          `,${today},1010,,,,5000,`, ",,3100,,,,,5000",
        ]}
        name="opening-balances"
        path="/accounting/opening-balances"
        unit={["set of balances", "sets of balances"]}
        because="the fund is not empty, or its balances already wait for approval."
        parse={(file) => parseOpening(file, today, { accounts, funds: funds.data ?? [], shareholders: people, investments: investments.data ?? [] })}
        toBody={({ poolId, date, lines }) => ({ poolId, date, lines })}
      />
    </>
  );
}
