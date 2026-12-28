import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { useStats } from "@/hooks/useStats";
import Link from "next/link";
import { Activity, Blocks, Layers } from "lucide-react";
import { useAccount } from "@/components/account/account-context";
import { accountRequest } from "@/lib/account-api";

type KeyUsage = { name: string; last_used_at: string | null };

const Stats = () => {
  const { personal } = useAccount();
  const [latest, setLatest] = useState<KeyUsage | null>();
  const [failed, setFailed] = useState(false);
  const totalMemories = useSelector(
    (state: RootState) => state.profile.totalMemories,
  );
  const totalApps = useSelector((state: RootState) => state.profile.totalApps);
  const creationVersion = useSelector(
    (state: RootState) => state.memories.creationVersion,
  );
  const { fetchStats } = useStats();

  useEffect(() => {
    fetchStats();
  }, [creationVersion]);

  useEffect(() => {
    if (!personal) return;
    let controller: AbortController;
    function loadUsage() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      setFailed(false);
      accountRequest<KeyUsage[]>("api-keys/", { signal })
        .then((keys) => {
          const used = keys.filter((key) => key.last_used_at);
          used.sort(
            (a, b) => Date.parse(b.last_used_at!) - Date.parse(a.last_used_at!),
          );
          setLatest(used[0] ?? null);
        })
        .catch(() => {
          if (!signal.aborted) setFailed(true);
        });
    }
    loadUsage();
    window.addEventListener("recalldesk:refresh", loadUsage);
    return () => {
      controller.abort();
      window.removeEventListener("recalldesk:refresh", loadUsage);
    };
  }, [personal]);

  return (
    <section
      aria-label="Workspace summary"
      className={`grid grid-cols-2 overflow-hidden rounded-xl border bg-[#f8faf8] ${personal ? "md:grid-cols-[1fr_1fr_2fr]" : ""}`}
    >
      <Link
        href="/memories"
        className="group border-r p-4 hover:bg-muted lg:p-5"
      >
        <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
          <Layers size={16} className="text-primary" /> Memories
        </div>
        <h2 className="mt-3 text-3xl font-medium tracking-tight tabular-nums group-hover:text-primary">
          {totalMemories}
          <span className="sr-only">
            {" "}
            {totalMemories === 1 ? "Memory" : "Memories"}
          </span>
        </h2>
      </Link>
      <Link href="/apps" className="group p-4 hover:bg-muted lg:p-5">
        <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
          <Blocks size={16} className="text-primary" /> Apps
        </div>
        <div className="mt-3 text-3xl font-medium tracking-tight tabular-nums group-hover:text-primary">
          {totalApps}
        </div>
      </Link>
      {personal && (
        <Link
          href="/agents"
          className="col-span-2 min-w-0 border-t bg-[hsl(var(--tint))] p-4 hover:bg-emerald-100/60 md:col-span-1 md:border-l md:border-t-0 lg:p-5"
        >
          <div className="flex items-center gap-2 text-[13px] font-medium text-primary">
            <Activity size={16} /> Last API key use
          </div>
          <div className="mt-3 truncate font-semibold" title={latest?.name}>
            {failed
              ? "Activity unavailable"
              : latest === undefined
                ? "Loading..."
                : (latest?.name ?? "No recorded use")}
          </div>
          {latest?.last_used_at && (
            <time
              className="mt-1 block text-[13px] text-muted-foreground"
              dateTime={latest.last_used_at}
            >
              {new Date(latest.last_used_at).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </time>
          )}
        </Link>
      )}
    </section>
  );
};

export default Stats;
