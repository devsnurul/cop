"use client";

import { accountSchema, CLUB_UPLOAD_HEAD, parseClubMoney } from "@cop/contracts";
import { FileUp } from "lucide-react";
import { z } from "zod";
import { Loaded } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { RequestUpload } from "@/components/upload";
import { todayIn } from "@/lib/dates";

export const UploadMoney = () => <PanelButton label="Upload a file" title="Upload income and spending from a file" icon={FileUp} wide><Records /></PanelButton>;

function Records() {
  const { organization } = useOrganization();
  const today = todayIn(organization.timezone);
  return (
    <Loaded query={useOrgQuery("/accounting/accounts", z.array(accountSchema))}>
      {(accounts) => {
        const codeOf = (type: string) => accounts.find((a) => a.type === type && !a.control)?.code;
        const [income, spending] = [codeOf("income"), codeOf("expense")];
        if (!income && !spending) return <p>Accounting is not set up yet, or it has no account for this. Someone who manages the books can do that under Accounting.</p>;
        return (
          <RequestUpload
            about="Donations, sponsors, rent, equipment and similar. Upload membership fees on the Fees page."
            head={CLUB_UPLOAD_HEAD}
            sample={[...(income ? [`Income,${income},Donation from a sponsor,5000,${today},Bank transfer,BANK-1001`] : []), ...(spending ? [`Spending,${spending},New footballs,1200,${today},Cash,RECEIPT-1002`] : [])]}
            name="income-and-spending"
            path="/club-money"
            parse={(file) => parseClubMoney(file, today, accounts)}
            toBody={(value) => ({ ...value, eventId: null })}
          />
        );
      }}
    </Loaded>
  );
}
