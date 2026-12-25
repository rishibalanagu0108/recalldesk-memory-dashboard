"use client";

import { createContext, useContext } from "react";

export interface Profile {
  id: string;
  user_id: string;
  email: string;
  name: string | null;
}
export const AccountContext = createContext<{
  personal: boolean;
  profile: Profile | null;
  logout: () => Promise<void>;
}>({
  personal: false,
  profile: null,
  logout: async () => {},
});
export const useAccount = () => useContext(AccountContext);
export function useDashboardApiOrigin() {
  const { personal } = useAccount();
  return personal
    ? "/backend"
    : process.env.NEXT_PUBLIC_API_URL || "http://localhost:8765";
}
