// providers/InitialLoadContext.tsx
"use client";

import React, { createContext, useContext, useState, useEffect, ReactNode } from "react";

interface InitialLoadContextType {
  isFirstVisit: boolean;
  completeFirstVisit: () => void;
}

const InitialLoadContext = createContext<InitialLoadContextType | undefined>(undefined);

export function InitialLoadProvider({ children }: { children: ReactNode }) {
  const [isFirstVisit, setIsFirstVisit] = useState(false);
  const [hasChecked, setHasChecked] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      let hasLoaded = false;
      try { hasLoaded = sessionStorage.getItem("hasLoadedOnce") === "true"; } catch { /* Treat unavailable storage as a first visit. */ }
      setIsFirstVisit(!hasLoaded);
      setHasChecked(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const completeFirstVisit = () => {
    try { sessionStorage.setItem("hasLoadedOnce", "true"); } catch { /* Continue without persistent session storage. */ }
    setIsFirstVisit(false);
  };

  return (
    <InitialLoadContext.Provider value={{ isFirstVisit, completeFirstVisit }}>
      {!hasChecked && <div className="fixed inset-0 bg-off-white z-99999" />}
      {children}
    </InitialLoadContext.Provider>
  );
}

export const useInitialLoad = () => {
  const context = useContext(InitialLoadContext);
  if (!context) throw new Error("useInitialLoad must be used within InitialLoadProvider");
  return context;
};
