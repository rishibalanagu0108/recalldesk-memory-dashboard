import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Category, Client } from "../../../components/types";
import { MemoryTable } from "./MemoryTable";
import { MemoryPagination } from "./MemoryPagination";
import Link from "next/link";
import { ArrowRight, Layers } from "lucide-react";
import { PageSizeSelector } from "./PageSizeSelector";
import { useMemoriesApi } from "@/hooks/useMemoriesApi";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MemoryTableSkeleton } from "@/skeleton/MemoryTableSkeleton";
import { useSelector } from "react-redux";
import type { RootState } from "@/store/store";

export function MemoriesSection() {
  const router = useRouter();
  const dashboard = usePathname() === "/";
  const searchParams = useSearchParams();
  const { fetchMemories } = useMemoriesApi();
  const creationVersion = useSelector(
    (state: RootState) => state.memories.creationVersion,
  );
  const [memories, setMemories] = useState<any[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);

  const currentPage = Number(searchParams.get("page")) || 1;
  const itemsPerPage = Number(searchParams.get("size")) || 10;
  const [selectedCategory, setSelectedCategory] = useState<Category | "all">(
    "all",
  );
  const [selectedClient, setSelectedClient] = useState<Client | "all">("all");

  useEffect(() => {
    const loadMemories = async () => {
      setIsLoading(true);
      try {
        const searchQuery = searchParams.get("search") || "";
        const result = await fetchMemories(
          searchQuery,
          currentPage,
          itemsPerPage,
        );
        setMemories(result.memories);
        setTotalItems(result.total);
        setTotalPages(result.pages);
      } catch (error) {
        console.error("Failed to fetch memories:", error);
      }
      setIsLoading(false);
    };

    loadMemories();
  }, [currentPage, itemsPerPage, fetchMemories, searchParams, creationVersion]);

  const setCurrentPage = (page: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", page.toString());
    params.set("size", itemsPerPage.toString());
    router.push(`?${params.toString()}`);
  };

  const handlePageSizeChange = (size: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", "1"); // Reset to page 1 when changing page size
    params.set("size", size.toString());
    router.push(`?${params.toString()}`);
  };

  if (isLoading) {
    return (
      <div className="w-full bg-transparent">
        <MemoryTableSkeleton />
        <div className="flex flex-wrap gap-3 items-center justify-between mt-4">
          <div className="h-8 w-32 bg-slate-50 rounded animate-pulse" />
          <div className="h-8 w-48 bg-slate-50 rounded animate-pulse" />
          <div className="h-8 w-32 bg-slate-50 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full bg-transparent">
      <div>
        {memories.length > 0 ? (
          <>
            <MemoryTable />
            <div className="flex flex-wrap gap-3 items-center justify-between mt-4">
              <PageSizeSelector
                pageSize={itemsPerPage}
                onPageSizeChange={handlePageSizeChange}
              />
              <div className="text-sm text-muted-foreground mr-2">
                Showing {(currentPage - 1) * itemsPerPage + 1} to{" "}
                {Math.min(currentPage * itemsPerPage, totalItems)} of{" "}
                {totalItems} {totalItems === 1 ? "memory" : "memories"}
              </div>
              <MemoryPagination
                currentPage={currentPage}
                totalPages={totalPages}
                setCurrentPage={setCurrentPage}
              />
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center py-14 text-center border-t">
            <div className="mb-4 rounded-xl bg-[hsl(var(--tint))] p-3 text-primary">
              <Layers size={22} strokeWidth={1.7} />
            </div>
            <h3 className="text-base font-medium">No memories found</h3>
            <p className="text-muted-foreground mt-1 mb-4">
              {searchParams.get("search") ||
              selectedCategory !== "all" ||
              selectedClient !== "all"
                ? "Try adjusting your filters"
                : dashboard
                  ? "Your saved memories will appear here."
                  : "Use Create Memory to save your first note."}
            </p>
            {searchParams.get("search") ||
            selectedCategory !== "all" ||
            selectedClient !== "all" ? (
              <Button
                variant="outline"
                onClick={() => {
                  router.push("/memories");
                  setSelectedCategory("all");
                  setSelectedClient("all");
                }}
              >
                Clear Filters
              </Button>
            ) : dashboard ? (
              <Link href="/memories" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
                Go to Memories <ArrowRight size={15} />
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
