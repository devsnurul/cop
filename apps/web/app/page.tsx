import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ServiceStatus } from "./service-status";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Combination of Power</h1>
        <p className="text-muted-foreground">
          This platform is being built. Sign-in and organizations come next.
        </p>
      </header>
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
