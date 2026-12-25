"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useDispatch } from "react-redux";
import { signOut } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase-client";
import { accountRequest, AccountError } from "@/lib/account-api";
import { setUserId } from "@/store/profileSlice";
import { Navbar } from "@/components/Navbar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AccountContext, type Profile } from "./account-context";

const authPaths = new Set([
  "/sign-in",
  "/sign-up",
  "/reset-password",
  "/verify-email",
]);

export function AccountShell({
  personal,
  children,
}: {
  personal: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isPublic = personal && authPaths.has(pathname);
  const dispatch = useDispatch();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failed, setFailed] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    if (!personal || isPublic) return;
    let cancelled = false;
    accountRequest<Profile>("me")
      .then((account) => {
        if (!cancelled) {
          dispatch(setUserId(account.user_id));
          setProfile(account);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        if (
          error instanceof AccountError &&
          [401, 403].includes(error.status)
        ) {
          window.location.replace("/sign-in");
        } else {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [personal, isPublic, dispatch]);

  async function logout() {
    setLogoutError("");
    try {
      await accountRequest("auth/logout", { method: "POST" });
    } catch {
      setLogoutError("Could not confirm sign-out. Please try again.");
      return;
    }
    try {
      await signOut(firebaseAuth());
    } catch {
      /* Backend cookie is cleared independently. */
    }
    window.location.replace("/sign-in");
  }

  return (
    <AccountContext.Provider value={{ personal, profile, logout }}>
      {isPublic ? (
        <main className="min-h-screen overflow-auto">{children}</main>
      ) : personal && !profile ? (
        <main className="grid h-screen place-items-center text-zinc-400">
          {failed ? (
            <div className="text-center">
              <p>Could not load your account.</p>
              <button
                className="mt-3 underline text-white"
                onClick={() => window.location.reload()}
              >
                Retry
              </button>
            </div>
          ) : (
            "Loading your dashboard..."
          )}
        </main>
      ) : (
        <>
          <Navbar />
          {logoutError && (
            <p
              role="alert"
              className="bg-red-950 px-4 py-2 text-sm text-red-300"
            >
              {logoutError}
            </p>
          )}
          <ScrollArea className="h-[calc(100vh-64px)]">{children}</ScrollArea>
        </>
      )}
    </AccountContext.Provider>
  );
}
