"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Copy, KeyRound, Plus, RotateCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useAccount } from "@/components/account/account-context";
import { accountRequest } from "@/lib/account-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Agent = { id: string; name: string; is_active: boolean };
type Permissions = {
  can_read: boolean;
  can_write: boolean;
  can_delete: boolean;
  can_delete_all: boolean;
};
type AgentKey = Permissions & {
  id: string;
  app_id: string;
  name: string;
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
};
const scopeLabels: Record<keyof Permissions, string> = {
  can_read: "Read memories",
  can_write: "Write memories",
  can_delete: "Delete specific memories",
  can_delete_all: "Delete all accessible memories",
};
const defaults: Permissions = {
  can_read: true,
  can_write: false,
  can_delete: false,
  can_delete_all: false,
};
const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleDateString() : "—";

export default function AgentsPage() {
  const { personal } = useAccount();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [keys, setKeys] = useState<AgentKey[]>([]);
  const [agentName, setAgentName] = useState("");
  const [appId, setAppId] = useState("");
  const [keyName, setKeyName] = useState("");
  const [expiration, setExpiration] = useState("");
  const [permissions, setPermissions] = useState(defaults);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const origin = process.env.NEXT_PUBLIC_MCP_ORIGIN;

  async function refresh() {
    const [stats, list] = await Promise.all([
      accountRequest<{ apps: Agent[] }>("stats/"),
      accountRequest<AgentKey[]>("api-keys/"),
    ]);
    setAgents(stats.apps);
    setKeys(list);
    setAppId((current) =>
      stats.apps.some((agent) => agent.id === current)
        ? current
        : stats.apps[0]?.id || "",
    );
    setReady(true);
  }
  useEffect(() => {
    if (personal) void refresh().catch((err) => setError(err.message));
  }, [personal]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  function register(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const agent = await accountRequest<Agent>("apps/", {
        method: "POST",
        body: JSON.stringify({ name: agentName.trim() }),
      });
      setAgentName("");
      setAppId(agent.id);
    });
  }
  function issue(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const key = await accountRequest<AgentKey & { secret: string }>(
        "api-keys/",
        {
          method: "POST",
          body: JSON.stringify({
            app_id: appId,
            name: keyName.trim(),
            ...permissions,
            ...(expiration
              ? { expires_at: new Date(expiration).toISOString() }
              : {}),
          }),
        },
      );
      setSecret(key.secret);
      setCopied(false);
      setKeyName("");
      setExpiration("");
      setPermissions(defaults);
    });
  }
  function rotate(key: AgentKey) {
    if (
      !window.confirm(
        `Rotate ${key.name}? The current key will stop working immediately.`,
      )
    )
      return;
    void run(async () => {
      const replacement = await accountRequest<AgentKey & { secret: string }>(
        `api-keys/${key.id}/rotate`,
        { method: "POST" },
      );
      setSecret(replacement.secret);
      setCopied(false);
    });
  }
  function revoke(key: AgentKey) {
    if (
      !window.confirm(
        `Revoke ${key.name}? Requests using this key will be rejected.`,
      )
    )
      return;
    void run(async () => {
      await accountRequest(`api-keys/${key.id}`, { method: "DELETE" });
    });
  }
  if (!personal)
    return (
      <main className="container py-12">
        <h1 className="text-base font-semibold">Agent access</h1>
        <p className="mt-2 text-muted-foreground">
          Personal agent keys are available with a personal account.
        </p>
        <Link href="/apps" className="text-primary">
          View connected apps
        </Link>
      </main>
    );

  return (
    <main className="container py-7 space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          Agents & API keys
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Register agents and control what they can do with your memories.
        </p>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {secret && (
        <section
          className="rounded-lg border border-border bg-[hsl(var(--tint))] p-5 space-y-3"
          aria-label="New API key"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Your new API key</h2>
            <KeyRound size={18} className="text-primary" />
          </div>
          <p className="text-sm text-slate-700">
            Copy this secret now. It is shown only once.
          </p>
          <div className="flex flex-wrap gap-2">
            <code
              data-testid="new-api-key"
              className="min-w-0 flex-1 break-all rounded border border-border bg-white p-3 text-xs"
            >
              {secret}
            </code>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret);
                  setCopied(true);
                } catch {
                  setError(
                    "Could not copy automatically. Select and copy the key manually.",
                  );
                }
              }}
            >
              <Copy size={15} className="mr-2" />
              {copied ? "Copied" : "Copy key"}
            </Button>
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              setSecret(null);
              setCopied(false);
            }}
          >
            Done
          </Button>
        </section>
      )}
      <div className="grid lg:grid-cols-2 gap-5">
        <section className="rounded-lg border border-border bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold">Register an agent</h2>
          <form onSubmit={register} className="space-y-3">
            <Label htmlFor="agent-name">Agent name</Label>
            <Input
              id="agent-name"
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              required
              maxLength={128}
              placeholder="e.g. Coding assistant"
            />
            <Button type="submit" disabled={busy || !agentName.trim()}>
              <Plus className="mr-2" size={16} /> Register agent
            </Button>
          </form>
          <div className="border-t border-border pt-4">
            <h3 className="text-sm font-medium mb-3">Registered agents</h3>
            {!ready ? (
              <p className="text-sm text-muted-foreground">Loading agents…</p>
            ) : agents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No agents registered yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {agents.map((agent) => (
                  <li key={agent.id} className="flex justify-between text-sm">
                    <Link
                      href={`/apps/${agent.id}`}
                      className="hover:underline"
                    >
                      {agent.name}
                    </Link>
                    <span
                      className={
                        agent.is_active
                          ? "text-emerald-700"
                          : "text-muted-foreground"
                      }
                    >
                      {agent.is_active ? "Active" : "Paused"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        <section className="rounded-lg border border-border bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold">Issue an API key</h2>
          <form onSubmit={issue} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="key-agent">Agent</Label>
              <select
                id="key-agent"
                className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm"
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
                required
              >
                <option value="">Select an agent</option>
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="key-name">Key name</Label>
              <Input
                id="key-name"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                maxLength={128}
                required
                placeholder="e.g. Local development"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="key-expiration">Expiration (optional)</Label>
              <Input
                id="key-expiration"
                type="datetime-local"
                value={expiration}
                onChange={(e) => setExpiration(e.target.value)}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium mb-2">Permissions</legend>
              {(Object.keys(scopeLabels) as (keyof Permissions)[]).map(
                (scope) => (
                  <label
                    key={scope}
                    className="flex items-center gap-2 text-sm text-slate-700"
                  >
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={permissions[scope]}
                      onChange={(e) =>
                        setPermissions({
                          ...permissions,
                          [scope]: e.target.checked,
                        })
                      }
                    />
                    {scopeLabels[scope]}
                  </label>
                ),
              )}
            </fieldset>
            <Button
              type="submit"
              disabled={
                busy ||
                Boolean(secret) ||
                !appId ||
                !keyName.trim() ||
                !Object.values(permissions).some(Boolean)
              }
            >
              <KeyRound size={16} className="mr-2" /> Issue key
            </Button>
          </form>
        </section>
      </div>
      <section className="rounded-lg border border-border bg-white overflow-hidden">
        <div className="p-5 border-b border-border">
          <h2 className="text-base font-semibold">API keys</h2>
          <p className="text-sm text-muted-foreground">
            Manage active and revoked credentials.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-muted-foreground bg-slate-50">
              <tr>
                {[
                  "Name / Agent",
                  "Permissions",
                  "Status",
                  "Last used",
                  "Expires",
                  "Actions",
                ].map((label) => (
                  <th className="px-4 py-3 font-medium" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const expired =
                  key.expires_at && new Date(key.expires_at) <= new Date();
                const inactive = Boolean(key.revoked_at || expired);
                return (
                  <tr key={key.id} className="border-t border-border">
                    <td className="px-4 py-3 font-medium">
                      {key.name}
                      <span className="block text-xs text-muted-foreground">
                        {agents.find((agent) => agent.id === key.app_id)?.name}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {(Object.keys(scopeLabels) as (keyof Permissions)[])
                        .filter((scope) => key[scope])
                        .map((scope) => scopeLabels[scope])
                        .join(", ")}
                    </td>
                    <td
                      className={`px-4 py-3 ${inactive ? "text-muted-foreground" : "text-emerald-700"}`}
                    >
                      {key.revoked_at
                        ? "Revoked"
                        : expired
                          ? "Expired"
                          : "Active"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {key.last_used_at
                        ? new Date(key.last_used_at).toLocaleString(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })
                        : "Never"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDate(key.expires_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={inactive || busy || Boolean(secret)}
                          onClick={() => rotate(key)}
                          aria-label={`Rotate ${key.name}`}
                        >
                          <RotateCw size={15} /> Rotate
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={Boolean(key.revoked_at) || busy}
                          onClick={() => revoke(key)}
                          aria-label={`Revoke ${key.name}`}
                        >
                          <Trash2 size={15} /> Revoke
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {ready && keys.length === 0 && (
            <p className="py-8 text-center text-muted-foreground text-sm">
              No API keys issued yet.
            </p>
          )}
        </div>
      </section>
      <section className="rounded-lg border border-border bg-white p-5 space-y-3">
        <h2 className="text-base font-semibold">Connect with MCP</h2>
        <p className="text-sm text-muted-foreground">
          Configure your client for Streamable HTTP. Use an issued key in the
          Authorization header.
        </p>
        <pre className="rounded bg-white p-4 text-sm overflow-auto">
          {JSON.stringify(
            {
              url: origin ? `${origin}/mcp/http` : "/mcp/http",
              headers: { Authorization: "Bearer YOUR_API_KEY" },
            },
            null,
            2,
          )}
        </pre>
      </section>
    </main>
  );
}
