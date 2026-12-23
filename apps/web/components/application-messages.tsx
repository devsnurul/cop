import type { Application } from "@cop/contracts";
import { formatDate } from "@/components/app-ui";

export const APPLICATION_STATUS: Record<Application["status"], string> = {
  submitted: "Waiting for review", info_requested: "Question asked", approved: "Approved", rejected: "Not approved", withdrawn: "Withdrawn",
};

export function ApplicationMessages({ application, applicantLabel }: { application: Application; applicantLabel: string }) {
  return (
    <ul className="space-y-2 border-l pl-3 text-sm">
      {application.messages.map((message) => (
        <li key={message.at + message.body}>
          <p className="text-muted-foreground">
            {message.fromApplicant ? applicantLabel : application.organizationName}, {formatDate(message.at)}
          </p>
          <p className="break-words whitespace-pre-wrap">{message.body}</p>
        </li>
      ))}
    </ul>
  );
}
