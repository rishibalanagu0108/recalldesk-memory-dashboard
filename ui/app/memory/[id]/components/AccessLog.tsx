import { Activity } from "lucide-react";
import { useEffect, useState } from "react";
import { useMemoriesApi } from "@/hooks/useMemoriesApi";
import { constants } from "@/components/shared/source-app";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";

interface AccessLogEntry {
  id: string;
  app_name: string;
  accessed_at: string;
}

interface AccessLogProps {
  memoryId: string;
}

export function AccessLog({ memoryId }: AccessLogProps) {
  const { fetchAccessLogs } = useMemoriesApi();
  const accessEntries = useSelector(
    (state: RootState) => state.memories.accessLogs,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const loadAccessLogs = async () => {
      setFailed(false);
      setIsLoading(true);
      try {
        await fetchAccessLogs(memoryId);
      } catch {
        setFailed(true);
      } finally {
        setIsLoading(false);
      }
    };

    loadAccessLogs();
  }, [memoryId]);

  if (isLoading || failed) {
    return (
      <div className="w-full max-w-md mx-auto rounded-lg overflow-hidden bg-slate-50 text-foreground p-6">
        <p className="text-center text-muted-foreground">
          {failed ? "Could not load access history." : "Loading access logs..."}
        </p>
      </div>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border">
      <div className="flex items-center gap-2 border-b bg-[#f8faf8] px-5 py-4">
        <Activity size={17} className="text-primary" />
        <h2 className="font-semibold">Access Log</h2>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {accessEntries.length}{" "}
          {accessEntries.length === 1 ? "entry" : "entries"}
        </span>
      </div>
      {accessEntries.length === 0 ? (
        <p className="px-5 py-6 text-muted-foreground">
          No access recorded yet.
        </p>
      ) : (
        <ul className="max-h-[450px] divide-y overflow-y-auto">
          {accessEntries.map((entry: AccessLogEntry) => {
            const name =
              constants[entry.app_name as keyof typeof constants]?.name ??
              entry.app_name;
            const date = new Date(
              /Z$|[+-]\d{2}:\d{2}$/.test(entry.accessed_at)
                ? entry.accessed_at
                : entry.accessed_at + "Z",
            );
            return (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
              >
                <span className="font-medium">{name}</span>
                <time
                  className="text-xs tabular-nums text-muted-foreground"
                  dateTime={entry.accessed_at}
                >
                  {date.toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "medium",
                  })}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
