import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ServiceStatus } from "./service-status";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Combination of Power</h1>
        <p className="text-muted-foreground">
          Shared investments, managed together. Accounts are ready. Organizations come next.
        </p>
      </header>
      <div className="flex gap-3">
        <Button asChild>
          <Link href="/login">Sign in</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/register">Create an account</Link>
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Service status</CardTitle>
          <CardDescription>Live checks of the services the platform runs on.</CardDescription>
        </CardHeader>
        <CardContent>
          <ServiceStatus />
        </CardContent>
      </Card>
    </main>
  );
}
