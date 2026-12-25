import type React from "react";
import "@/app/globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { AccountShell } from "@/components/account/AccountShell";
import { firebaseDashboard } from "@/lib/dashboard-auth";
import { Toaster } from "@/components/ui/toaster";
import { Providers } from "./providers";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "RecallDesk Memory Dashboard",
  description: "Browse and manage memories shared by connected assistants",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="h-screen font-sans antialiased flex flex-col bg-zinc-950">
        <Providers>
          <ThemeProvider
            attribute="class"
            defaultTheme="dark"
            enableSystem
            disableTransitionOnChange
          >
            <AccountShell personal={firebaseDashboard()}>{children}</AccountShell>
            <Toaster />
          </ThemeProvider>
        </Providers>
      </body>
    </html>
  );
}
