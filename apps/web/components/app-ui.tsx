"use client";

import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, CircleAlert, CircleCheck, RotateCw } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import type { FieldValues } from "react-hook-form";
import type { z, ZodType } from "zod";
import { Mark } from "@/components/brand";
import { notify } from "@/components/notice";
import { SimpleForm, type SimpleFormProps } from "@/components/simple-form";
import { useStepUp } from "@/components/step-up";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { callPage, codeOf, messageOf, retry } from "@/lib/api";

/** `back` is for the page of one item, and leads to its list. */
export function PageHeading({ title, about, back, badge }: { title: string; about?: string | undefined; back?: { href: string; label: string }; badge?: ReactNode }) {
  return (
    <div className="space-y-1">
      {back && <Link href={back.href} prefetch={false} className="text-muted-foreground hover:text-foreground -ml-1 inline-flex items-center gap-1 py-1 text-sm"><ChevronLeft aria-hidden className="size-4" /> {back.label}</Link>}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-3xl font-semibold tracking-tight break-words sm:text-4xl">{title}</h1>
        {badge}
      </div>
      {about && <p className="text-muted-foreground">{about}</p>}
    </div>
  );
}

export function Section({ title, about, action, children }: { title: string; about?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        {about && <CardDescription>{about}</CardDescription>}
        {action && <CardAction>{action}</CardAction>}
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

type Query<T> = { data: T | undefined; error: unknown; isPending: boolean; isFetching: boolean; refetch: () => Promise<unknown> };

/** Loading, error and empty states for one query. */
export function Loaded<T>({ query, empty, children }: { query: Query<T>; empty?: string; children: (data: T) => ReactNode }) {
  if (query.isPending) return <Loading />;
  if (query.error || query.data === undefined) {
    return (
      <>
        <Failure error={query.error} />
        {!["NOT_ALLOWED", "NOT_FOUND"].includes(codeOf(query.error) ?? "") && <Retry query={query} />}
      </>
    );
  }
  if (empty && Array.isArray(query.data) && query.data.length === 0) return <Empty>{empty}</Empty>;
  return children(query.data);
}

/** A list that the API gives in pages. `path` holds the filters. */
export function usePages<T extends ZodType>(path: string, item: T) {
  return useInfiniteQuery({
    queryKey: ["pages", path],
    queryFn: ({ pageParam }) => callPage(path, item, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    select: (data): z.output<T>[] => data.pages.flatMap((page) => page.items),
    // The old list stays while a new search loads, so the page does not jump.
    placeholderData: keepPreviousData,
    retry,
  });
}

/** The pages loaded so far, and a button for the next one. */
export function Pages<T>({ query, empty, children }: { query: Query<T[]> & { hasNextPage: boolean; isFetchingNextPage: boolean; isFetchNextPageError: boolean; fetchNextPage: () => Promise<unknown> }; empty: string; children: (items: T[]) => ReactNode }) {
  const more = query.isFetchNextPageError;
  return (
    <div className="space-y-4" aria-busy={query.isFetching}>
      <Loaded query={{ ...query, error: more ? null : query.error }} empty={empty}>{children}</Loaded>
      {more && <Failure error={query.error} />}
      {query.hasNextPage && (
        <Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          {query.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  );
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

/** When `onSubmit` gives back a text, a panel shows that text instead of `done`. */
export function SaveForm<T extends FieldValues>({ done, onSubmit, ...form }: SimpleFormProps<T> & { done: string }) {
  const save = useSave();
  const box = useRef<HTMLDivElement>(null);
  const [saves, setSaves] = useState(0);
  return (
    <div ref={box} className="space-y-4">
      {saves > 0 && <p role="status" className="text-success flex items-center gap-2 text-sm font-medium"><CircleCheck aria-hidden className="size-4 shrink-0" /> {done}</p>}
      <SimpleForm<T>
        {...form}
        key={saves}
        onSubmit={async (values) => {
          // In a panel, the panel closes and the message shows on the page.
          const panel = box.current?.closest("dialog");
          const reply = await save(() => onSubmit(values));
          setSaves(saves + 1);
          if (!panel) return;
          panel.close();
          notify(typeof reply === "string" ? reply : done);
        }}
      />
    </div>
  );
}

/** `confirm` is a question shown before anything happens. `about` tells buttons with the same label apart for screen readers. `primary` is for the main action, which is not a loss. */
export function ActionButton({ label, about, primary = false, confirm, run }: { label: string; about?: string | undefined; primary?: boolean; confirm?: string; run: () => Promise<unknown> }) {
  const save = useSave();
  const [asking, setAsking] = useState(false);
  const action = useMutation({ mutationFn: () => save(run), onSettled: () => setAsking(false) });
  const start = () => (confirm && !asking ? setAsking(true) : action.mutate());
  return (
    <div className="space-y-2">
      {asking && <p role="alert" className="text-sm">{confirm}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant={primary ? "default" : asking ? "destructive" : "outline"} disabled={action.isPending} onClick={start}>
          {action.isPending ? "Please wait…" : asking ? `Yes, ${label.toLowerCase()}` : label}
          {about && <span className="sr-only">, {about}</span>}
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
