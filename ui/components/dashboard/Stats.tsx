import { useEffect } from "react";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { useStats } from "@/hooks/useStats";
import Link from "next/link";

const Stats = () => {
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

  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      <h2 className="tabular-nums">
        <span className="font-medium text-foreground">{totalMemories}</span>{" "}
        {totalMemories === 1 ? "Memory" : "Memories"}
      </h2>
      <Link href="/apps" className="border-l pl-3 hover:text-primary">
        <span className="font-medium text-foreground">{totalApps}</span>{" "}
        {totalApps === 1 ? "App" : "Apps"}
      </Link>
    </div>
  );
};

export default Stats;
