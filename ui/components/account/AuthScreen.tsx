"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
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
  "sign-in": ["Welcome back", "Sign in to RecallDesk with your email."],
  "sign-up": ["Create your account", "Use an email address you can verify."],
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
  const [visible, setVisible] = useState(false);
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
    <section className="min-h-screen grid place-items-center px-6 py-12">
      <div className="w-full max-w-[360px]">
        <div className="mb-10 flex items-center gap-2">
          <Image
            src="/logo.svg"
            alt=""
            width={26}
            height={26}
            className="rounded-md bg-primary p-1"
          />
          <span className="text-lg font-semibold tracking-tight">
            RecallDesk
          </span>
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {copy[mode][0]}
          </h1>
          <p className="mt-2 mb-7 text-sm text-muted-foreground">
            {copy[mode][1]}
          </p>
          {mode === "verify-email" ? (
            <div className="space-y-4">
              {verificationEmail && (
                <p className="text-sm font-medium break-all">
                  {verificationEmail}
                </p>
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
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    {mode === "sign-in" && (
                      <a
                        href="/reset-password"
                        className="text-[13px] font-medium text-primary hover:underline"
                      >
                        Forgot password?
                      </a>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="password"
                      type={visible ? "text" : "password"}
                      className="pr-11"
                      autoComplete={
                        mode === "sign-up" ? "new-password" : "current-password"
                      }
                      disabled={!ready}
                      required
                      minLength={mode === "sign-up" ? 6 : undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      aria-label={visible ? "Hide password" : "Show password"}
                      className="absolute right-0 top-0 grid size-10 place-items-center text-muted-foreground hover:text-foreground"
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {mode === "sign-up" && (
                    <p className="text-xs text-muted-foreground">
                      Use at least 6 characters.
                    </p>
                  )}
                </div>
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
            <p role="alert" className="mt-4 text-sm text-red-700">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="mt-4 text-sm text-emerald-700">
              {notice}
            </p>
          )}
          <div className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "sign-in" ? (
              <>
                New to RecallDesk?{" "}
                <a
                  href="/sign-up"
                  className="text-primary font-medium hover:underline"
                >
                  Create account
                </a>
              </>
            ) : (
              <a
                href="/sign-in"
                className="text-primary font-medium hover:underline"
              >
                Back to sign in
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
