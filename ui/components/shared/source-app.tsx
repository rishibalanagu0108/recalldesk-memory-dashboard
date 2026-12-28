import { Blocks } from "lucide-react";
import Image from "next/image";

export const Icon = ({ source }: { source: string }) => {
  return (
    <div className="w-4 h-4 rounded-full bg-slate-100 flex items-center justify-center overflow-hidden -mr-1">
      <Image
        src={source}
        alt=""
        width={16}
        height={16}
        className={source.endsWith(".svg") ? "invert" : ""}
      />
    </div>
  );
};

const constants = {
  claude: {
    name: "Claude",
    icon: <Icon source="/images/claude.webp" />,
  },
  openmemory: {
    name: "OpenMemory",
    icon: <Icon source="/images/open-memory.svg" />,
  },
  cursor: {
    name: "Cursor",
    icon: <Icon source="/images/cursor.png" />,
  },
  cline: {
    name: "Cline",
    icon: <Icon source="/images/cline.png" />,
  },
  roocline: {
    name: "Roo Cline",
    icon: <Icon source="/images/roocline.png" />,
  },
  windsurf: {
    name: "Windsurf",
    icon: <Icon source="/images/windsurf.png" />,
  },
  witsy: {
    name: "Witsy",
    icon: <Icon source="/images/witsy.png" />,
  },
  enconvo: {
    name: "Enconvo",
    icon: <Icon source="/images/enconvo.png" />,
  },
  augment: {
    name: "Augment",
    icon: <Icon source="/images/augment.png" />,
  },
};

export function appDisplay(source?: string | null) {
  const key = source?.trim();
  if (key && Object.prototype.hasOwnProperty.call(constants, key)) {
    return constants[key as keyof typeof constants];
  }
  return {
    name: key || "Unknown app",
    icon: <Blocks size={16} className="shrink-0 text-muted-foreground" />,
  };
}

export default function SourceApp({ source }: { source?: string | null }) {
  const { name, icon } = appDisplay(source);
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-left">
      {icon}
      <span className="break-words text-[13px] font-medium">{name}</span>
    </span>
  );
}
