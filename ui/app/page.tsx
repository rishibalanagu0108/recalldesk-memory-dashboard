"use client";

import { Install } from "@/components/dashboard/Install";
import Stats from "@/components/dashboard/Stats";
import { MemoryFilters } from "@/app/memories/components/MemoryFilters";
import { MemoriesSection } from "@/app/memories/components/MemoriesSection";
import Link from "next/link";
import { ArrowRight, ChevronDown } from "lucide-react";

export default function DashboardPage() {
  return (
    <main className="container py-7">
      <div className="relative mb-6 flex items-start justify-between gap-2">
        <h1 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight">
          Dashboard
        </h1>
        <details className="group sm:relative">
          <summary className="ml-auto flex w-fit cursor-pointer items-center gap-2 rounded-md border px-2 sm:px-3 py-2 text-[13px] font-medium hover:bg-muted">
            Connection setup
            <ChevronDown size={15} className="group-open:rotate-180" />
          </summary>
          <div className="absolute right-0 z-20 mt-2 w-full rounded-xl border bg-white p-5 shadow-lg sm:w-[380px]">
            <Install />
          </div>
        </details>
      </div>
      <Stats />
      <div className="mb-4 mt-8 flex items-center justify-between">
        <h2 className="text-base font-semibold">Memories</h2>
        <Link
          href="/memories"
          className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          View all <ArrowRight size={15} />
        </Link>
      </div>
      <MemoryFilters />
      <MemoriesSection />
    </main>
  );
}
