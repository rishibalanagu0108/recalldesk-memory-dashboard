"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useDispatch } from "react-redux";
import { signOut } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase-client";
import { accountRequest, AccountError } from "@/lib/account-api";
import { setUserId } from "@/store/profileSlice";
import { Navbar } from "@/components/Navbar";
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
        <main className="grid h-screen place-items-center text-muted-foreground">
          {failed ? (
            <div className="text-center">
              <p>Could not load your account.</p>
              <button
                className="mt-3 underline text-primary"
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
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <Navbar />
          <div className="flex min-w-0 flex-1 flex-col">
            {logoutError && (
              <p
                role="alert"
                className="bg-red-50 px-4 py-2 text-sm text-red-800"
              >
                {logoutError}
              </p>
            )}
            <div className="min-h-0 flex-1 overflow-auto">{children}</div>
          </div>
        </div>
      )}
    </AccountContext.Provider>
  );
}
