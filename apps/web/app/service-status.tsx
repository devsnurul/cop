"use client";

import { useQuery } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchHealth } from "@/lib/api";

const labels = { database: "Database", storage: "File storage" } as const;

export function ServiceStatus() {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    retry: 1,
  });

  if (isPending) {
    return (
      <div role="status" aria-label="Checking services" className="space-y-3">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <CircleAlert aria-hidden />
        <AlertTitle>The API can&apos;t be reached</AlertTitle>
        <AlertDescription>
          <p>Check that it is running, then try again.</p>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <ul className="divide-y">
      {(["database", "storage"] as const).map((name) => (
        <li key={name} className="flex items-center justify-between py-3">
          <span>{labels[name]}</span>
          {data.checks[name] === "ok" ? (
            <Badge variant="secondary">Working</Badge>
          ) : (
            <Badge variant="destructive">Not working</Badge>
          )}
        </li>
      ))}
    </ul>
  );
}
