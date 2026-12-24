"use client";

import { doneSchema, type Me } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { Bell, Building2, Check, ChevronsUpDown, Coffee, Download, LogOut, Menu, Search, ShieldCheck, Smartphone, type LucideIcon, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Announcements } from "@/components/announcements";
import { Initial, Logo, Mark } from "@/components/brand";
import { CommandPalette } from "@/components/command-palette";
import { Notice } from "@/components/notice";
import { currentTheme, setTheme, ThemeButton, THEMES, type Theme } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { callApi, openPage } from "@/lib/api";
import { install, useCanInstall, useOnline } from "@/lib/install";
import { findPage, ORG_PAGES, orgPages, PLATFORM_PAGES, shownPages } from "@/lib/navigation";
import { useIds } from "@/lib/path";
import { useAccess, useNotifications, useOrganizations } from "@/lib/session";
import { SITE_NAME } from "@/lib/site";
import { cn } from "@/lib/utils";

const ACCOUNT_PAGES: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/organizations", label: "Organizations", icon: Building2 },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/security", label: "My account", icon: UserRound },
];
const MENU = "pop bg-card text-card-foreground z-50 min-w-60 rounded-xl border p-1.5 text-sm shadow-lg shadow-black/10";
const MENU_ITEM = "data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 outline-none";
const LINE = "bg-border -mx-1.5 my-1.5 h-px";

/** The sidebar and top bar of every private page. Without `me`, it shows only what needs no account. */
export function AppShell({ me, title, children }: { me: Me | undefined; title: string | undefined; children: ReactNode }) {
  const pathname = usePathname();
  const { orgId, itemId } = useIds();
  const { load, can, canAll } = useAccess(orgId);
  const [searching, setSearching] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const inPlatform = me?.platformAdmin === true && /^\/platform(\/|$)/.test(pathname);
  const base = inPlatform ? "/platform" : `/organizations/${orgId}`;
  const organization = load.data?.organization;
  const access = { features: organization?.features ?? [], can, canAll };
  const page = inPlatform ? findPage(pathname.slice(base.length), PLATFORM_PAGES) : orgId ? findPage(pathname.slice(base.length), organization ? orgPages(access) : ORG_PAGES) : undefined;
  const place = inPlatform ? "Platform" : organization?.name;
  const crumbs = [place, page?.label ?? title, itemId ? page?.item : undefined].filter((c) => c !== undefined);

  const tab = page && place ? `${page.label} | ${place}` : undefined;
  useEffect(() => {
    if (!tab) return;
    const apply = () => {
      if (document.title !== tab) document.title = tab;
    };
    apply();
    // After a link is followed, Next.js writes the title of the built page a moment later.
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, characterData: true, subtree: true });
    return () => watch.disconnect();
  }, [tab]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Not over another dialog, such as the one that asks for a code.
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setSearching(true);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const accountPages = me?.platformAdmin ? [...ACCOUNT_PAGES, { href: "/platform", label: "Platform", icon: ShieldCheck }] : ACCOUNT_PAGES;
  const groups = inPlatform ? PLATFORM_PAGES : organization ? shownPages(access) : [];
  const sidebar = (
    <>
      <div className="p-3">{me ? <OrganizationSwitcher current={organization} orgId={orgId} /> : <Link href="/organizations" className="block p-2"><Logo /></Link>}</div>
      <nav aria-label={inPlatform ? "Platform" : orgId ? "Organization" : "Main"} className="flex-1 space-y-5 overflow-y-auto px-3 pb-6">
        {orgId && load.isLoading ? (
          <div role="status" aria-label="Loading" className="space-y-2">
            {[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-8 w-full" />)}
          </div>
        ) : groups.length > 0 ? (
          groups.map(({ group, pages }) => (
            <div key={group ?? "top"}>
              {group && <p className="text-muted-foreground px-2.5 pb-1.5 text-xs">{group}</p>}
              <ul className="space-y-0.5">
                {pages.map((p) => <li key={p.path}><NavLink href={base + p.path} label={p.label} icon={p.icon} current={p.path === page?.path} /></li>)}
              </ul>
            </div>
          ))
        ) : (
          <ul className="space-y-0.5">
            {accountPages.map((p) => <li key={p.href}><NavLink {...p} current={pathname === p.href} /></li>)}
          </ul>
        )}
      </nav>
    </>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a href="#content" className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to the content
      </a>
      <aside className="bg-sidebar sticky top-0 hidden h-dvh flex-col border-r lg:flex">{sidebar}</aside>
      <dialog
        ref={drawer}
        aria-label="Menu"
        className="drawer bg-sidebar text-foreground m-0 h-dvh max-h-none w-72 max-w-[80vw] overflow-visible border-r open:flex open:flex-col"
        onClick={(event) => {
          if (event.target === event.currentTarget || (event.target as Element).closest("a")) drawer.current?.close();
        }}
      >
        <Button variant="secondary" size="icon" aria-label="Close the menu" className="absolute top-3 left-full ml-2" onClick={() => drawer.current?.close()}>
          <X aria-hidden />
        </Button>
        {sidebar}
      </dialog>

      <div className="min-w-0">
        <header className="bg-background/90 sticky top-0 z-30 flex h-14 items-center gap-1 border-b px-2 backdrop-blur-sm sm:px-6 lg:px-8">
          <Button variant="ghost" size="icon" aria-label="Open the menu" className="lg:hidden" onClick={() => drawer.current?.showModal()}>
            <Menu aria-hidden className="size-5" />
          </Button>
          <ol aria-label="Where you are" className="text-muted-foreground flex min-w-0 flex-1 items-center gap-2 text-sm">
            {crumbs.map((crumb, i) => {
              const last = i === crumbs.length - 1;
              return (
                <li key={i} aria-current={last ? "page" : undefined} className={cn("flex min-w-0 items-center gap-2", last ? "text-foreground font-medium" : "max-sm:hidden")}>
                  {i > 0 && <span aria-hidden className="text-muted-foreground font-normal max-sm:hidden">/</span>}
                  {last ? <span className="truncate">{crumb}</span> : <Link href={i === 0 ? base : base + (page?.path ?? "")} prefetch={false} className="hover:text-foreground truncate">{crumb}</Link>}
                </li>
              );
            })}
          </ol>
          {me && (
            <>
              <Button variant="outline" size="sm" aria-keyshortcuts="Control+K Meta+K" className="text-muted-foreground font-normal max-sm:size-9 max-sm:border-0 max-sm:bg-transparent sm:mr-1" onClick={() => setSearching(true)}>
                <Search aria-hidden />
                <span className="max-sm:sr-only">Go to…</span>
                <kbd aria-hidden className="ml-4 rounded border px-1.5 font-sans text-xs max-sm:hidden">Ctrl K</kbd>
              </Button>
              <NotificationBell />
            </>
          )}
          <ThemeButton />
          <UserMenu me={me} />
        </header>
        <Offline />
        {me && <Announcements />}
        <main id="content" tabIndex={-1} className="mx-auto max-w-5xl space-y-6 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-10">
          {children}
        </main>
      </div>
      {searching && <CommandPalette onClose={() => setSearching(false)} pages={[...groups.flatMap((g) => g.pages).map((p) => ({ ...p, href: base + p.path })), ...(inPlatform ? ACCOUNT_PAGES : accountPages), ...(me?.platformAdmin && !inPlatform ? PLATFORM_PAGES.flatMap((g) => g.pages).filter((p) => p.path).map((p) => ({ ...p, label: `Platform: ${p.label}`, href: `/platform${p.path}` })) : [])]} />}
      <Notice />
    </div>
  );
}

function NavLink({ href, label, icon: Icon, current }: { href: string; label: string; icon: LucideIcon; current: boolean }) {
  return (
    <Link
      href={href}
      prefetch={false} // Every page has all these links, and the free plan counts each request.
      aria-current={current ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors lg:py-1.5",
        "before:bg-primary before:absolute before:inset-y-2 before:-left-3 before:w-0.5 before:rounded-full before:transition-transform",
        current ? "bg-accent text-foreground font-medium" : "text-muted-foreground hover:bg-accent hover:text-foreground before:scale-y-0",
      )}
    >
      <Icon aria-hidden className={cn("size-4 shrink-0", current && "text-primary")} />
      {label}
    </Link>
  );
}

// The menus are not moved to the end of the page (no Portal), because everything outside an open drawer is out of reach.
function OrganizationSwitcher({ current, orgId }: { current: { name: string } | undefined; orgId: string }) {
  const organizations = useOrganizations();
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="hover:bg-accent data-[state=open]:bg-accent flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors">
        {current ? <Initial name={current.name} /> : <Mark className="h-8" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-tight font-semibold">{current?.name ?? SITE_NAME}</span>
          <span className="text-muted-foreground block text-xs leading-tight">{current ? "Switch organization" : "Choose an organization"}</span>
        </span>
        <ChevronsUpDown aria-hidden className="text-muted-foreground size-4 shrink-0" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start" sideOffset={4} className={MENU}>
        <div className="max-h-72 overflow-y-auto">
          {organizations.data?.map((o) => (
            <DropdownMenu.Item key={o.id} asChild>
              <Link href={`/organizations/${o.id}`} prefetch={false} className={MENU_ITEM} aria-current={o.id === orgId ? "true" : undefined}>
                <Initial name={o.name} className="size-6 rounded-md text-xs" />
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                {o.id === orgId && <Check aria-hidden className="size-4" />}
              </Link>
            </DropdownMenu.Item>
          ))}
        </div>
        {organizations.data && organizations.data.length > 0 && <DropdownMenu.Separator className={LINE} />}
        <DropdownMenu.Item asChild>
          <Link href="/organizations" prefetch={false} className={MENU_ITEM}>
            <Building2 aria-hidden className="text-muted-foreground size-4" /> All organizations
          </Link>
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

function NotificationBell() {
  const unread = useNotifications().data?.unread ?? 0;
  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link href="/notifications" prefetch={false} aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
        <Bell aria-hidden />
        {unread > 0 && (
          <span aria-hidden className="pop bg-primary text-primary-foreground absolute top-0.5 right-0 min-w-4.5 rounded-full px-1 text-center text-[0.6875rem] leading-4.5 font-semibold tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </Button>
  );
}

const Offline = () => (
  <p role="status" className="bg-foreground text-background text-center text-sm font-medium not-empty:px-4 not-empty:py-2">{useOnline() ? null : "You are offline. What you see may be old, and changes can't be saved."}</p>
);

function UserMenu({ me }: { me: Me | undefined }) {
  const [theme, setChoice] = useState<Theme>("system");
  const canInstall = useCanInstall();
  const signOut = useMutation({ mutationFn: () => callApi("POST", "/auth/logout", doneSchema), onSuccess: () => openPage("/login") });
  return (
    <DropdownMenu.Root modal={false} onOpenChange={(open) => open && setChoice(currentTheme())}>
      <DropdownMenu.Trigger aria-label="Your account" className="ml-1 rounded-full">
        {me ? <Initial name={me.name} className="rounded-full" /> : <span className="bg-secondary text-secondary-foreground grid size-8 place-items-center rounded-full"><UserRound aria-hidden className="size-4" /></span>}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" sideOffset={8} collisionPadding={8} className={MENU}>
        {me && (
          <DropdownMenu.Label className="px-2.5 py-2">
            <span className="block font-semibold">{me.name}</span>
            <span className="text-muted-foreground block max-w-60 truncate text-xs">{me.email}</span>
          </DropdownMenu.Label>
        )}
        <DropdownMenu.Item asChild>
          <Link href="/security" prefetch={false} className={MENU_ITEM}><UserRound aria-hidden className="text-muted-foreground size-4" /> My account</Link>
        </DropdownMenu.Item>
        <DropdownMenu.Item asChild>
          <Link href="/support" prefetch={false} className={MENU_ITEM}><Coffee aria-hidden className="text-muted-foreground size-4" /> Buy me a coffee</Link>
        </DropdownMenu.Item>
        {canInstall && (
          <DropdownMenu.Item className={MENU_ITEM} onSelect={() => void install()}>
            <Download aria-hidden className="text-muted-foreground size-4" /> Install on this device
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Item asChild>
          <Link href="/install" prefetch={false} className={MENU_ITEM}><Smartphone aria-hidden className="text-muted-foreground size-4" /> App for your phone</Link>
        </DropdownMenu.Item>
        <DropdownMenu.Separator className={LINE} />
        <DropdownMenu.Label className="text-muted-foreground px-2.5 py-1 text-xs">Theme</DropdownMenu.Label>
        <DropdownMenu.RadioGroup
          value={theme}
          onValueChange={(value) => {
            setTheme(value as Theme);
            setChoice(value as Theme);
          }}
        >
          {THEMES.map(([value, label]) => (
            <DropdownMenu.RadioItem key={value} value={value} className={MENU_ITEM} onSelect={(event) => event.preventDefault()}>
              <span className="grid size-4 place-items-center"><DropdownMenu.ItemIndicator><Check aria-hidden className="size-4" /></DropdownMenu.ItemIndicator></span>
              {label}
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
        <DropdownMenu.Separator className={LINE} />
        <DropdownMenu.Item
          className={MENU_ITEM}
          disabled={signOut.isPending}
          onSelect={(event) => {
            event.preventDefault();
            signOut.mutate();
          }}
        >
          <LogOut aria-hidden className="text-muted-foreground size-4" /> {signOut.isError ? "Try to sign out again" : "Sign out"}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}
