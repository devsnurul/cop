"use client";

import { useMutation, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, CircleCheck, RotateCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { FieldValues } from "react-hook-form";
import { Mark } from "@/components/brand";
import { SimpleForm, type SimpleFormProps } from "@/components/simple-form";
import { useStepUp } from "@/components/step-up";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { codeOf, messageOf } from "@/lib/api";

export function PageHeading({ title, about }: { title: string; about?: string | undefined }) {
  return (
    <div className="space-y-1">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
      {about && <p className="text-muted-foreground">{about}</p>}
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

export const Failure = ({ error }: { error: unknown }) =>
  error ? (
    <Alert variant="destructive">
      <CircleAlert aria-hidden />
      <AlertDescription>{messageOf(error)}</AlertDescription>
    </Alert>
  ) : null;

export const Retry = ({ query }: { query: { isFetching: boolean; refetch: () => Promise<unknown> } }) => (
  <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
    <RotateCw aria-hidden /> Try again
  </Button>
);

/** `page` stands for a whole page, and without it for a few rows. */
export const Loading = ({ page = false }: { page?: boolean }) => (
  <div role="status" aria-label="Loading" className={page ? "space-y-6" : "space-y-3"}>
    {page ? (
      <>
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </>
    ) : (
      <>
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-1/2" />
      </>
    )}
  </div>
);

/** Two pieces that are not joined yet. */
export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed px-4 py-8 text-center">
    <Mark apart className="h-8 opacity-70" />
    <p className="text-muted-foreground max-w-md text-sm text-balance">{children}</p>
  </div>
);

/** Loading, error and empty states for one query. */
export function Loaded<T>({ query, empty, children }: { query: UseQueryResult<T>; empty?: string; children: (data: T) => ReactNode }) {
  if (query.isPending) return <Loading />;
  if (query.isError) {
    return (
      <>
        <Failure error={query.error} />
        {codeOf(query.error) !== "NOT_ALLOWED" && <Retry query={query} />}
      </>
    );
  }
  if (empty && Array.isArray(query.data) && query.data.length === 0) return <Empty>{empty}</Empty>;
  return children(query.data);
}

export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group open:bg-background rounded-lg border">
      <summary className="hover:bg-accent flex list-none items-center justify-between gap-3 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors group-open:rounded-b-none">
        {label}
        <ChevronDown aria-hidden className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t p-4">{children}</div>
    </details>
  );
}

/** Runs a change, asks for a recent check if the API wants one, then reloads what is on screen. */
export function useSave() {
  const stepUp = useStepUp();
  const queries = useQueryClient();
  return async <T,>(action: () => Promise<T>): Promise<T> => {
    const result = await stepUp(action);
    await queries.invalidateQueries();
    return result;
  };
}

export function SaveForm<T extends FieldValues>({ done, onSubmit, ...form }: SimpleFormProps<T> & { done: string }) {
  const save = useSave();
  const [saves, setSaves] = useState(0);
  return (
    <>
      {saves > 0 && <p role="status" className="text-success flex items-center gap-2 text-sm font-medium"><CircleCheck aria-hidden className="size-4 shrink-0" /> {done}</p>}
      <SimpleForm<T>
        {...form}
        key={saves}
        onSubmit={async (values) => {
          await save(() => onSubmit(values));
          setSaves(saves + 1);
        }}
      />
    </>
  );
}

/** `confirm` is a question shown before anything happens. */
export function ActionButton({ label, confirm, run }: { label: string; confirm?: string; run: () => Promise<unknown> }) {
  const save = useSave();
  const [asking, setAsking] = useState(false);
  const action = useMutation({ mutationFn: () => save(run), onSettled: () => setAsking(false) });
  const start = () => (confirm && !asking ? setAsking(true) : action.mutate());
  return (
    <div className="space-y-2">
      {asking && <p className="text-sm">{confirm}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant={asking ? "destructive" : "outline"} disabled={action.isPending} onClick={start}>
          {action.isPending ? "Please wait…" : asking ? `Yes, ${label.toLowerCase()}` : label}
        </Button>
        {asking && (
          <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => setAsking(false)}>
            No
          </Button>
        )}
      </div>
      <Failure error={action.error} />
    </div>
  );
}

export const formatDate = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
