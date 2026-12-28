"use client";

import { Button } from "@/components/ui/button";
import { useState } from "react";
import { LayoutDashboard, Layers, Blocks, RefreshCw, Menu } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CreateMemoryDialog } from "@/app/memories/components/CreateMemoryDialog";
import { useMemoriesApi } from "@/hooks/useMemoriesApi";
import Image from "next/image";
import { useStats } from "@/hooks/useStats";
import { useAppsApi } from "@/hooks/useAppsApi";
import { KeyRound, LogOut, Settings } from "lucide-react";
import { useAccount } from "@/components/account/account-context";
import { useConfig } from "@/hooks/useConfig";

export function Navbar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { personal, profile, logout } = useAccount();

  const memoriesApi = useMemoriesApi();
  const appsApi = useAppsApi();
  const statsApi = useStats();
  const configApi = useConfig();

  // Define route matchers with typed parameter extraction
  const routeBasedFetchMapping: {
    match: RegExp;
    getFetchers: (params: Record<string, string>) => (() => Promise<any>)[];
  }[] = [
    {
      match: /^\/memory\/([^/]+)$/,
      getFetchers: ({ memory_id }) => [
        () => memoriesApi.fetchMemoryById(memory_id),
        () => memoriesApi.fetchAccessLogs(memory_id),
        () => memoriesApi.fetchRelatedMemories(memory_id),
      ],
    },
    {
      match: /^\/apps\/([^/]+)$/,
      getFetchers: ({ app_id }) => [
        () => appsApi.fetchAppMemories(app_id),
        () => appsApi.fetchAppAccessedMemories(app_id),
        () => appsApi.fetchAppDetails(app_id),
      ],
    },
    {
      match: /^\/memories$/,
      getFetchers: () => [memoriesApi.fetchMemories],
    },
    {
      match: /^\/apps$/,
      getFetchers: () => [appsApi.fetchApps],
    },
    {
      match: /^\/$/,
      getFetchers: () => [statsApi.fetchStats, memoriesApi.fetchMemories],
    },
    {
      match: /^\/settings$/,
      getFetchers: () => [configApi.fetchConfig],
    },
  ];

  const getFetchersForPath = (path: string) => {
    for (const route of routeBasedFetchMapping) {
      const match = path.match(route.match);
      if (match) {
        if (route.match.source.includes("memory")) {
          return route.getFetchers({ memory_id: match[1] });
        }
        if (route.match.source.includes("app")) {
          return route.getFetchers({ app_id: match[1] });
        }
        return route.getFetchers({});
      }
    }
    return [];
  };

  const handleRefresh = async () => {
    const fetchers = getFetchersForPath(pathname);
    await Promise.allSettled(fetchers.map((fn) => fn()));
  };

  const links = [
    { href: "/", label: "Dashboard", icon: LayoutDashboard },
    { href: "/memories", label: "Memories", icon: Layers },
    { href: "/apps", label: "Apps", icon: Blocks },
    ...(personal
      ? [{ href: "/agents", label: "Agent keys", icon: KeyRound }]
      : []),
    { href: "/settings", label: "Settings", icon: Settings },
  ];

  const brand = (
    <Link
      href="/"
      onClick={() => setOpen(false)}
      className="flex items-center gap-2 text-base font-semibold tracking-tight"
    >
      <Image
        src="/logo.svg"
        alt=""
        width={25}
        height={25}
        className="rounded-md bg-primary p-1"
      />
      RecallDesk
    </Link>
  );

  const navigation = (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <nav aria-label="Workspace" className="space-y-1">
        {links.map(({ href, label, icon: Icon }) => {
          const active =
            pathname === href ||
            (href === "/memories" && pathname.startsWith("/memory/")) ||
            (href === "/apps" && pathname.startsWith("/apps/"));
          return (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              aria-current={active ? "page" : undefined}
              className="flex h-10 items-center gap-3 rounded-md px-3 font-medium text-muted-foreground hover:bg-slate-100 hover:text-foreground aria-[current=page]:bg-blue-50 aria-[current=page]:text-primary"
            >
              <Icon size={17} strokeWidth={1.8} />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto pt-6">
        <div className="space-y-1 border-t pt-3">
          {personal && (
            <p
              className="truncate px-3 py-2 text-xs text-muted-foreground"
              title={profile?.email}
            >
              {profile?.email}
            </p>
          )}
          <Button
            variant="ghost"
            className="w-full justify-start gap-3 px-3 text-muted-foreground"
            onClick={() => {
              setOpen(false);
              void handleRefresh();
            }}
          >
            <RefreshCw /> Refresh
          </Button>
          {personal && (
            <Button
              variant="ghost"
              className="w-full justify-start gap-3 px-3 text-muted-foreground"
              onClick={() => {
                setOpen(false);
                void logout();
              }}
            >
              <LogOut /> Sign out
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <header className="shrink-0 bg-white md:flex md:w-56 md:flex-col md:border-r md:bg-slate-50/60 lg:w-60">
      <div className="flex h-16 items-center gap-3 border-b px-4 md:border-none md:px-6">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open navigation"
              className="md:hidden"
            >
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent
            side="left"
            className="flex w-72 flex-col gap-6 p-4 md:hidden"
            aria-describedby={undefined}
          >
            <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
            {brand}
            {navigation}
          </SheetContent>
        </Sheet>
        {brand}
        <div className="ml-auto md:hidden">
          <CreateMemoryDialog />
        </div>
      </div>
      <div className="hidden min-h-0 flex-1 flex-col gap-6 px-4 pb-4 pt-3 md:flex">
        <CreateMemoryDialog />
        {navigation}
      </div>
    </header>
  );
}
