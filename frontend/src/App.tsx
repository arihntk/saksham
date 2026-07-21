import { useState } from "react";
import { I18nProvider } from "./i18n/I18nContext";
import { SystemProvider } from "./context/SystemContext";
import { ToastProvider } from "./context/ToastContext";
import Sidebar from "./components/layout/Sidebar";
import VideoPanel from "./components/panels/VideoPanel";
import DoubtPanel from "./components/panels/DoubtPanel";
import StudyPanel from "./components/panels/StudyPanel";
import type { TabKey } from "./lib/types";
import styles from "./App.module.css";

export default function App() {
  const [tab, setTab] = useState<TabKey>("video");

  return (
    <I18nProvider>
      <SystemProvider>
        <ToastProvider>
          <div className={styles.shell}>
            <Sidebar active={tab} onSelect={setTab} />
            <main className={styles.main}>
              <div className={styles.content}>
                {tab === "video" && <VideoPanel />}
                {tab === "doubt" && <DoubtPanel />}
                {tab === "study" && <StudyPanel />}
              </div>
            </main>
          </div>
        </ToastProvider>
      </SystemProvider>
    </I18nProvider>
  );
}
