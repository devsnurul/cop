"use client";

import { useMutation, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { FieldValues } from "react-hook-form";
import { SimpleForm, type SimpleFormProps } from "@/components/simple-form";
import { useStepUp } from "@/components/step-up";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { codeOf, messageOf } from "@/lib/api";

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
      <AlertDescription>{messageOf(error)}</AlertDescription>
    </Alert>
  ) : null;

/** Loading, error and empty states for one query. */
export function Loaded<T>({ query, empty, children }: { query: UseQueryResult<T>; empty?: string; children: (data: T) => ReactNode }) {
  if (query.isPending) return <Skeleton role="status" aria-label="Loading" className="h-16 w-full" />;
  if (query.isError) {
    return (
      <>
        <Failure error={query.error} />
        {codeOf(query.error) !== "NOT_ALLOWED" && (
          <Button variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        )}
      </>
    );
  }
  if (empty && Array.isArray(query.data) && query.data.length === 0) return <p className="text-muted-foreground">{empty}</p>;
  return children(query.data);
}

export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="rounded-md border">
      <summary className="focus-visible:ring-ring/50 cursor-pointer rounded-md px-3 py-2 text-sm font-medium outline-none focus-visible:ring-[3px]">{label}</summary>
      <div className="space-y-4 border-t p-3">{children}</div>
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
      {saves > 0 && <p role="status">{done}</p>}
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
