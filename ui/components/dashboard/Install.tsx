"use client";

import React, { useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Copy, Check, Link2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useAccount } from "@/components/account/account-context";

const clientTabs = [
  { key: "claude", label: "Claude", icon: "/images/claude.webp" },
  { key: "cursor", label: "Cursor", icon: "/images/cursor.png" },
  { key: "cline", label: "Cline", icon: "/images/cline.png" },
  { key: "roocline", label: "Roo Cline", icon: "/images/roocline.png" },
  { key: "windsurf", label: "Windsurf", icon: "/images/windsurf.png" },
  { key: "witsy", label: "Witsy", icon: "/images/witsy.png" },
  { key: "enconvo", label: "Enconvo", icon: "/images/enconvo.png" },
  { key: "augment", label: "Augment", icon: "/images/augment.png" },
];

const allTabs = [{ key: "mcp", label: "MCP Link", icon: "🔗" }, ...clientTabs];

export const Install = () => {
  const { personal } = useAccount();
  const [copiedTab, setCopiedTab] = useState<string | null>(null);
  const user = process.env.NEXT_PUBLIC_USER_ID || "user";

  const URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8765";
  const hostedMcp = process.env.NEXT_PUBLIC_MCP_ORIGIN;

  const handleCopy = async (tab: string, isMcp: boolean = false) => {
    const text = isMcp
      ? `${URL}/mcp/openmemory/sse/${user}`
      : `npx @openmemory/install local ${URL}/mcp/${tab}/sse/${user} --client ${tab}`;

    try {
      // Try using the Clipboard API first
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        // Fallback: Create a temporary textarea element
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }

      // Update UI to show success
      setCopiedTab(tab);
      setTimeout(() => setCopiedTab(null), 1500); // Reset after 1.5s
    } catch (error) {
      console.error("Failed to copy text:", error);
      // You might want to add a toast notification here to show the error
    }
  };

  if (personal) {
    return (
      <section className="py-2 space-y-3">
        <h2 className="text-base font-semibold">Connect an AI agent</h2>
        <p className="text-muted-foreground">
          Register an agent and create a scoped key to connect it to your memory
          workspace.
        </p>
        <code className="block break-all bg-muted p-3 rounded">
          {hostedMcp ? `${hostedMcp}/mcp/http` : "/mcp/http"}
        </code>
        <Link
          href="/agents"
          className="inline-flex font-medium text-primary hover:underline"
        >
          Manage agent keys
        </Link>
      </section>
    );
  }
  if (hostedMcp) {
    return (
      <section>
        <h2 className="mb-3 text-base font-semibold">Connect an MCP client</h2>
        <code className="break-all">
          {hostedMcp}/mcp/openmemory/http/{user}
        </code>
        <p className="mt-2 text-sm text-muted-foreground">
          Use Streamable HTTP and set an Authorization bearer header with your
          API token.
        </p>
      </section>
    );
  }

  return (
    <div>
      <h2 className="text-base font-semibold mb-6">Install OpenMemory</h2>

      <Tabs defaultValue="claude" className="w-full">
        <TabsList className="bg-transparent border-b border-border rounded-none w-full justify-start gap-0 p-0 flex overflow-x-auto">
          {allTabs.map(({ key, label, icon }) => (
            <TabsTrigger
              key={key}
              value={key}
              className="rounded-none px-3 pb-2 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none data-[state=active]:text-primary gap-2"
            >
              {icon.startsWith("/") ? (
                <div>
                  <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center overflow-hidden">
                    <Image src={icon} alt={label} width={40} height={40} />
                  </div>
                </div>
              ) : (
                <Link2 size={16} />
              )}
              <span>{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        {/* MCP Tab Content */}
        <TabsContent value="mcp" className="mt-6">
          <Card className="bg-white border-border">
            <CardHeader className="py-4">
              <CardTitle className="text-foreground text-xl">
                MCP Link
              </CardTitle>
            </CardHeader>
            <hr className="border-border" />
            <CardContent className="py-4">
              <div className="relative">
                <pre className="bg-slate-50 px-4 py-3 rounded-md overflow-x-auto text-sm">
                  <code className="text-slate-700">
                    {URL}/mcp/openmemory/sse/{user}
                  </code>
                </pre>
                <div>
                  <button
                    className="absolute top-0 right-0 py-3 px-4 rounded-md hover:bg-slate-200 bg-slate-100"
                    aria-label="Copy to clipboard"
                    onClick={() => handleCopy("mcp", true)}
                  >
                    {copiedTab === "mcp" ? (
                      <Check className="h-5 w-5 text-green-700" />
                    ) : (
                      <Copy className="h-5 w-5 text-muted-foreground" />
                    )}
                  </button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Client Tabs Content */}
        {clientTabs.map(({ key }) => (
          <TabsContent key={key} value={key} className="mt-6">
            <Card className="bg-white border-border">
              <CardHeader className="py-4">
                <CardTitle className="text-foreground text-xl">
                  {key.charAt(0).toUpperCase() + key.slice(1)} Installation
                  Command
                </CardTitle>
              </CardHeader>
              <hr className="border-border" />
              <CardContent className="py-4">
                <div className="relative">
                  <pre className="bg-slate-50 px-4 py-3 rounded-md overflow-x-auto text-sm">
                    <code className="text-slate-700">
                      {`npx @openmemory/install local ${URL}/mcp/${key}/sse/${user} --client ${key}`}
                    </code>
                  </pre>
                  <div>
                    <button
                      className="absolute top-0 right-0 py-3 px-4 rounded-md hover:bg-slate-200 bg-slate-100"
                      aria-label="Copy to clipboard"
                      onClick={() => handleCopy(key)}
                    >
                      {copiedTab === key ? (
                        <Check className="h-5 w-5 text-green-700" />
                      ) : (
                        <Copy className="h-5 w-5 text-muted-foreground" />
                      )}
                    </button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
};

export default Install;
