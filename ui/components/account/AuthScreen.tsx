"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase-client";
import { accountRequest } from "@/lib/account-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Mode = "sign-in" | "sign-up" | "reset-password" | "verify-email";
const copy = {
  "sign-in": ["Welcome back", "Sign in to your personal memory workspace."],
  "sign-up": [
    "Create your account",
    "Give your AI agents a memory of their own.",
  ],
  "reset-password": [
    "Reset your password",
    "Enter your email to receive a password reset link.",
  ],
  "verify-email": [
    "Verify your email",
    "Check your inbox for a verification link, then return here.",
  ],
};

async function startSession(user: User) {
  const token = await user.getIdToken(true);
  await accountRequest("auth/session", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  await signOut(firebaseAuth());
  window.location.replace("/");
}

export function AuthScreen({ mode }: { mode: Mode }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");

  useEffect(() => {
    try {
      const auth = firebaseAuth();
      setReady(true);
      if (mode === "verify-email") {
        void auth
          .authStateReady()
          .then(() => setVerificationEmail(auth.currentUser?.email || ""));
      }
    } catch {
      setError("Account authentication has not been configured.");
    }
  }, [mode]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (err) {
      const code = (err as { code?: string }).code;
      const messages: Record<string, string> = {
        "auth/invalid-credential":
          "Check your email and password and try again.",
        "auth/email-already-in-use":
          "An account may already exist. Sign in or reset your password.",
        "auth/weak-password": "Choose a password with at least six characters.",
        "auth/too-many-requests": "Too many attempts. Please try again later.",
      };
      setError(
        (code && messages[code]) ||
          (code
            ? "Authentication could not be completed. Try again."
            : err instanceof Error
              ? err.message
              : "Something went wrong."),
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const auth = firebaseAuth();
      if (mode === "reset-password") {
        try {
          await sendPasswordResetEmail(auth, email.trim());
        } catch (err) {
          if ((err as { code?: string }).code !== "auth/user-not-found")
            throw err;
        }
        setNotice("If an account exists, a password reset link has been sent.");
        return;
      }
      if (mode === "sign-up") {
        const credential = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password,
        );
        await sendEmailVerification(credential.user);
        window.location.assign("/verify-email");
        return;
      }
      const { user } = await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );
      if (!user.emailVerified) {
        window.location.assign("/verify-email");
        return;
      }
      await startSession(user);
    });
  }

  async function verify(resend = false) {
    await run(async () => {
      const auth = firebaseAuth();
      await auth.authStateReady();
      const user = auth.currentUser;
      if (!user) {
        window.location.assign("/sign-in");
        return;
      }
      if (resend) {
        await sendEmailVerification(user);
        setNotice("Verification email sent.");
        return;
      }
      await user.reload();
      if (!user.emailVerified) {
        setNotice("Email is not verified yet. Check your inbox.");
        return;
      }
      // A fresh sign-in may be needed after waiting for the verification email.
      try {
        await startSession(user);
      } catch {
        await signOut(auth);
        window.location.assign("/sign-in");
      }
    });
  }

  return (
    <section className="min-h-screen grid place-items-center px-5 py-12 bg-[radial-gradient(ellipse_at_top_left,_rgba(124,58,237,0.18),_transparent_45%)]">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-3">
          <Image src="/logo.svg" alt="" width={34} height={34} />
          <span className="text-2xl font-semibold tracking-tight">
            RecallDesk
          </span>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-7 sm:p-9 shadow-2xl">
          <h1 className="text-2xl font-semibold tracking-tight">
            {copy[mode][0]}
          </h1>
          <p className="mt-2 mb-7 text-sm text-zinc-400">{copy[mode][1]}</p>
          {mode === "verify-email" ? (
            <div className="space-y-4">
              {verificationEmail && (
                <p className="text-sm text-zinc-300">{verificationEmail}</p>
              )}
              <Button
                className="w-full"
                disabled={busy || !ready}
                onClick={() => void verify()}
              >
                I've verified my email
              </Button>
              <Button
                className="w-full"
                variant="outline"
                disabled={busy || !ready}
                onClick={() => void verify(true)}
              >
                Resend verification email
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  disabled={!ready}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              {mode !== "reset-password" && (
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete={
                      mode === "sign-up" ? "new-password" : "current-password"
                    }
                    disabled={!ready}
                    required
                    minLength={mode === "sign-up" ? 6 : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              )}
              {mode === "sign-in" && (
                <a
                  href="/reset-password"
                  className="block text-right text-sm text-violet-400 hover:underline"
                >
                  Forgot password?
                </a>
              )}
              <Button
                className="w-full"
                type="submit"
                disabled={busy || !ready}
              >
                {busy
                  ? "Please wait…"
                  : mode === "sign-up"
                    ? "Create account"
                    : mode === "reset-password"
                      ? "Send reset link"
                      : "Sign in"}
              </Button>
            </form>
          )}
          {error && (
            <p role="alert" className="mt-4 text-sm text-red-400">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="mt-4 text-sm text-emerald-400">
              {notice}
            </p>
          )}
          <div className="mt-6 border-t border-zinc-800 pt-5 text-center text-sm text-zinc-400">
            {mode === "sign-in" ? (
              <>
                New to RecallDesk?{" "}
                <a href="/sign-up" className="text-violet-400 hover:underline">
                  Create account
                </a>
              </>
            ) : (
              <a href="/sign-in" className="text-violet-400 hover:underline">
                Back to sign in
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
