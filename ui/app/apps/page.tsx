"use client";

import { AppFilters } from "./components/AppFilters";
import { AppGrid } from "./components/AppGrid";
import "@/styles/animation.css";

export default function AppsPage() {
  return (
    <main className="flex-1 py-6">
      <div className="container">
        <h1 className="mb-6 text-base font-semibold tracking-tight">Apps</h1>
        <div className="mt-1 animate-fade-slide-down">
          <AppFilters />
        </div>
        <div className="animate-fade-slide-down delay-1">
          <AppGrid />
        </div>
      </div>
    </main>
  );
}
