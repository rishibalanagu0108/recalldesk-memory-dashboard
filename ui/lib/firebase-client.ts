"use client";

import { getApps, initializeApp } from "firebase/app";
import {
  browserSessionPersistence,
  getAuth,
  initializeAuth,
} from "firebase/auth";

export function firebaseAuth() {
  const existing = getApps()[0];
  if (existing) return getAuth(existing);
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  if (
    !config.apiKey ||
    !config.projectId ||
    !config.authDomain ||
    !config.appId
  ) {
    throw new Error("Account authentication has not been configured.");
  }
  return initializeAuth(initializeApp(config), {
    persistence: browserSessionPersistence,
  });
}
