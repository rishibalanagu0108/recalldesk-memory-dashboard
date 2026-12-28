import type React from "react";
import { ArrowRight } from "lucide-react";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";

import { constants } from "@/components/shared/source-app";
import { App } from "@/store/appsSlice";
import Image from "next/image";
import Link from "next/link";

interface AppCardProps {
  app: App;
}

export function AppCard({ app }: AppCardProps) {
  const appConfig =
    constants[app.name as keyof typeof constants] || constants.default;
  const isActive = app.is_active;

  return (
    <Card className="bg-white text-foreground border-border">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <div className="relative z-10 rounded-full overflow-hidden bg-slate-100 w-6 h-6 flex items-center justify-center flex-shrink-0">
            {appConfig.iconImage ? (
              <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center overflow-hidden">
                <Image
                  src={appConfig.iconImage}
                  alt={appConfig.name}
                  width={28}
                  height={28}
                />
              </div>
            ) : (
              <div className="w-6 h-6 flex items-center justify-center">
                {appConfig.icon}
              </div>
            )}
          </div>
          <h2 className="text-base font-semibold">{appConfig.name}</h2>
        </div>
      </CardHeader>
      <CardContent className="pb-4 my-1">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-muted-foreground text-sm mb-1">
              Memories Created
            </p>
            <p className="text-base font-medium">
              {app.total_memories_created.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-sm mb-1">
              Memories Accessed
            </p>
            <p className="text-base font-medium">
              {app.total_memories_accessed.toLocaleString()}
            </p>
          </div>
        </div>
      </CardContent>
      <CardFooter className="border-t border-border p-0 px-6 py-2 flex justify-between items-center">
        <div
          className={`${
            isActive
              ? "bg-green-50 text-green-800 hover:bg-green-500/20"
              : "bg-red-500/20 text-red-700 hover:bg-red-500/20"
          } rounded-lg px-2 py-0.5 flex items-center text-sm`}
        >
          <span className="h-2 w-2 my-auto mr-1 rounded-full inline-block bg-current"></span>
          {isActive ? "Active" : "Inactive"}
        </div>
        <Link
          href={`/apps/${app.id}`}
          className="flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          View details <ArrowRight size={14} />
        </Link>
      </CardFooter>
    </Card>
  );
}
