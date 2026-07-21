import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { getHealth, getKnowledgeStatus } from "../api/client";
import type { ConnectionMode, Language } from "../lib/types";

interface SystemState {
  mode: ConnectionMode;
  backendOnline: boolean;
  kbReady: boolean;
  kbChecked: boolean;
  language: Language;
  setLanguage: (language: Language) => void;
  setKbReady: (ready: boolean) => void;
  refreshSystem: () => Promise<void>;
  refreshKnowledge: () => Promise<void>;
}

const SystemCtx = createContext<SystemState | null>(null);

function withTimeout(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}

export function SystemProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ConnectionMode>("offline");
  const [kbReady, setKbReady] = useState(false);
  const [kbChecked, setKbChecked] = useState(false);
  const [language, setLanguage] = useState<Language>("hi");

  const refreshKnowledge = useCallback(async () => {
    try {
      const data = await getKnowledgeStatus(withTimeout(15000));
      setKbReady(Boolean(data.ready || data.has_documents));
    } catch {
      setKbReady(false);
    } finally {
      setKbChecked(true);
    }
  }, []);

  const refreshSystem = useCallback(async () => {
    let online = false;
    try {
      const health = await getHealth(withTimeout(8000));
      online = true;
      setMode(health.local_litert?.available ? "local" : "cloud");
    } catch {
      setMode("offline");
    }
    if (online) {
      await refreshKnowledge();
    } else {
      setKbReady(false);
      setKbChecked(true);
    }
  }, [refreshKnowledge]);

  useEffect(() => {
    void refreshSystem();
  }, [refreshSystem]);

  const value: SystemState = {
    mode,
    backendOnline: mode !== "offline",
    kbReady,
    kbChecked,
    language,
    setLanguage,
    setKbReady,
    refreshSystem,
    refreshKnowledge,
  };

  return <SystemCtx.Provider value={value}>{children}</SystemCtx.Provider>;
}

export function useSystem(): SystemState {
  const ctx = useContext(SystemCtx);
  if (!ctx) throw new Error("useSystem must be used within SystemProvider");
  return ctx;
}
