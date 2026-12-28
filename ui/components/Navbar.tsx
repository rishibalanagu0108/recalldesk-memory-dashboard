"use client";

import { Button } from "@/components/ui/button";
import { LayoutDashboard, Layers, Blocks, RefreshCw } from "lucide-react";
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

  return (
    <header className="shrink-0 border-b bg-white">
      <div className="container flex flex-wrap items-center justify-between gap-x-1 md:gap-x-6 lg:gap-x-8">
        <Link
          href="/"
          className="flex h-14 items-center gap-2 font-semibold tracking-tight text-[15px] sm:text-base"
        >
          <Image
            src="/logo.svg"
            alt=""
            width={24}
            height={24}
            className="rounded-md bg-primary p-1"
          />
          RecallDesk
        </Link>
        <nav
          aria-label="Workspace"
          className="order-last flex w-full justify-between gap-3 md:justify-start md:gap-4 overflow-x-auto md:order-none md:w-auto md:flex-1 lg:gap-6"
        >
          {links.map(({ href, label, icon: Icon }) => {
            const active =
              pathname === href ||
              (href === "/memories" && pathname.startsWith("/memory/")) ||
              (href === "/apps" && pathname.startsWith("/apps/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className="flex h-11 shrink-0 items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-primary md:h-16"
              >
                <Icon size={15} className="hidden lg:block" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <Button
            onClick={handleRefresh}
            variant="ghost"
            size="sm"
            aria-label="Refresh"
            title="Refresh"
            className="px-1.5 text-muted-foreground"
          >
            <RefreshCw />
          </Button>
          <CreateMemoryDialog />
          {personal && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void logout()}
              aria-label="Sign out"
              title={profile?.email}
              className="px-1.5 text-muted-foreground"
            >
              <LogOut />
              <span className="hidden xl:inline">Sign out</span>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
