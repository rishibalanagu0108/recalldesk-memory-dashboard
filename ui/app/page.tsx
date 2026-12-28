"use client";

import { Install } from "@/components/dashboard/Install";
import Stats from "@/components/dashboard/Stats";
import { MemoryFilters } from "@/app/memories/components/MemoryFilters";
import { MemoriesSection } from "@/app/memories/components/MemoriesSection";
import { ChevronDown } from "lucide-react";

export default function DashboardPage() {
  return (
    <main className="container py-7">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <Stats />
      </div>
      <MemoryFilters />
      <MemoriesSection />
      <details className="group mt-8 border-t">
        <summary className="flex cursor-pointer items-center justify-between py-4 font-medium hover:text-primary">
          Connection setup
          <ChevronDown size={16} className="group-open:rotate-180" />
        </summary>
        <Install />
      </details>
    </main>
  );
}
