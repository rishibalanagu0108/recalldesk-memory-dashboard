import { Skeleton } from "@/components/ui/skeleton";

export function MemorySkeleton() {
  return (
    <div className="container mx-auto py-8 px-4">
      <div className="rounded-lg border border-border bg-white overflow-hidden">
        <div className="p-6">
          <div className="flex justify-between items-center mb-6">
            <Skeleton className="h-8 w-48 bg-slate-50" />
            <div className="flex gap-2">
              <Skeleton className="h-8 w-24 bg-slate-50" />
              <Skeleton className="h-8 w-24 bg-slate-50" />
            </div>
          </div>

          <div className="border-l-2 border-border pl-4 mb-6">
            <Skeleton className="h-6 w-full bg-slate-50" />
          </div>

          <div className="mt-6 pt-6 border-t border-border">
            <Skeleton className="h-4 w-48 bg-slate-50" />
          </div>
        </div>
      </div>
    </div>
  );
} 