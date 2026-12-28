"use client";

import { useEffect, useState } from "react";
import { accountRequest } from "@/lib/account-api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function PersonalSettings() {
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState("");
  useEffect(() => {
    accountRequest<{ openmemory: { custom_instructions: string | null } }>(
      "config/",
    )
      .then((config) =>
        setInstructions(config.openmemory.custom_instructions || ""),
      )
      .catch((err) => setStatus(err.message))
      .finally(() => setBusy(false));
  }, []);
  async function save(reset = false) {
    setBusy(true);
    setStatus("");
    try {
      if (reset) {
        await accountRequest("config/reset", { method: "POST" });
        setInstructions("");
      } else
        await accountRequest("config/", {
          method: "PATCH",
          body: JSON.stringify({
            openmemory: { custom_instructions: instructions || null },
          }),
        });
      setStatus(reset ? "Settings reset." : "Settings saved.");
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : "Could not save settings.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="container max-w-3xl py-7 space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Manage your personal memory preferences.
        </p>
      </div>
      <section className="rounded-lg border p-4 sm:p-6 space-y-4">
        <Label htmlFor="instructions">Custom memory instructions</Label>
        <Textarea
          id="instructions"
          rows={8}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          disabled={busy}
          placeholder="How should your agents remember information?"
        />
        <div className="flex flex-wrap gap-3">
          <Button disabled={busy} onClick={() => void save()}>
            Save settings
          </Button>
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => void save(true)}
          >
            Reset defaults
          </Button>
        </div>
        {status && (
          <p role="status" className="text-sm text-muted-foreground">
            {status}
          </p>
        )}
      </section>
    </main>
  );
}
