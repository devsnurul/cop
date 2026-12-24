"use client";

import { MAX_PEOPLE, parsePeopleCsv, PEOPLE_CSV_HEAD } from "@cop/contracts";
import { FileUp } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ActionButton } from "@/components/app-ui";
import { useRegister } from "@/components/fees";
import { Table } from "@/components/finance";
import { notify } from "@/components/notice";
import { useOrganization } from "@/components/organization";
import { PanelButton, useClosePanel } from "@/components/panel";
import { ChooseFile, Unused, Wrong, type ChosenFile } from "@/components/upload";
import { ApiFailure, callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const MOST = 300;
const SAMPLE = [PEOPLE_CSV_HEAD, "Rahim Uddin,,Senior,2026-01-15,+8801700000000,rahim@example.com,1990-05-20,", 'Nila Akter,,Junior,2026-02-01,,,2014-08-09,"Mother, +8801800000000"'];

export const ImportPanel = () => <PanelButton label="Import a list" title="Import people from a file" icon={FileUp} wide><Import /></PanelButton>;

function Import() {
  const { organization } = useOrganization();
  const close = useClosePanel();
  const [file, setFile] = useState<ChosenFile | null>(null);
  const room = MAX_PEOPLE - (useRegister().data?.length ?? 0);
  const { rows, unused } = parsePeopleCsv(file?.rows ?? "", todayIn(organization.timezone));
  const people = rows.flatMap((r) => (r.person ? [r.person] : []));
  const wrong = rows.filter((r) => r.error);
  const send = async () => {
    let created: number;
    try {
      ({ created } = await callApi("POST", `/organizations/${organization.id}/people/import`, z.object({ created: z.number() }), { people }));
    } catch (error) {
      // There is no box for each field here, so what the API says about a row is shown in full.
      const about = error instanceof ApiFailure ? Object.entries(error.fields).map(([path, messages]) => `${people[Number(path.split(".")[1])]?.name ?? "The list"}: ${messages.join(" ")}`) : [];
      throw about.length > 0 ? new ApiFailure("NOT_VALID", about.join(" ")) : error;
    }
    close();
    notify(`${created} ${created === 1 ? "person was" : "people were"} added.`);
  };
  return (
    <>
      <p className="text-sm">Columns: {PEOPLE_CSV_HEAD.replaceAll(",", ", ").toLowerCase()}. Only the name must be filled in. Use date cells in Excel, or write dates as 2026-01-31. Someone without a joining date joins today.</p>
      <p className="text-muted-foreground text-sm">Excel can drop the first 0 of a phone number, so look at the list before you add it.</p>
      <ChooseFile sample={SAMPLE} name="people" onChoose={setFile} />
      {file && rows.length === 0 && <p role="alert" className="text-destructive text-sm">There is nobody in this file.</p>}
      {rows.length > 0 && (
        <>
          <p role="status" className={wrong.length > 0 || rows.length > MOST || rows.length > room ? "text-destructive text-sm font-medium" : "text-sm font-medium"}>
            {rows.length > MOST ? `This file has ${rows.length} people. One file can have ${MOST}, so split it.`
              : rows.length > room ? `The register can hold ${MAX_PEOPLE} people and has room for ${room} more. This file has ${rows.length}.`
              : wrong.length > 0 ? `${wrong.length} of ${rows.length} lines need a correction. Change the file and choose it again. Nobody was added yet.`
              : `${rows.length} ${rows.length === 1 ? "person is" : "people are"} ready. Check them before you add them.`}
          </p>
          <Unused columns={unused} />
          <Wrong rows={wrong} />
          {wrong.length === 0 && rows.length <= MOST && rows.length <= room && <ActionButton key={file?.id} label={`Add ${rows.length === 1 ? "this person" : `these ${rows.length} people`}`} primary run={send} />}
          <Table
            text
            head={["Name", "Number", "Category", "Joined", "Phone"]}
            keys={rows.map((r) => String(r.line))}
            rows={rows.slice(0, MOST).map(({ person, text: t }) => [
              <span key="name">{t.name || "No name"}<span className="text-muted-foreground block text-xs font-normal">{[t.email, t.bornOn && `born ${t.bornOn}`, t.contact].filter(Boolean).join(", ")}</span></span>,
              t.memberNo || "Next free", t.category, person ? formatDay(person.joinedOn) : t.joinedOn, t.phone,
            ])}
          />
        </>
      )}
    </>
  );
}
