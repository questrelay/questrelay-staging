import { useEffect } from "react";
import { AppProvider, useApp } from "./state";
import { isDesktop } from "./core/desktop";
import { Layout } from "./components/Layout";
import { Toasts } from "./components/Toasts";
import { SetupPage } from "./pages/SetupPage";
import { DashboardPage } from "./pages/DashboardPage";
import { NewGuidePage } from "./pages/NewGuidePage";
import { GuidesPage } from "./pages/GuidesPage";
import { GuidePage } from "./pages/GuidePage";
import { ReputationPage } from "./pages/ReputationPage";
import { AddonPage } from "./pages/AddonPage";
import { SettingsPage } from "./pages/SettingsPage";
import { Compass } from "lucide-react";

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { route, navigate, settings, dataset, dataLoading, dataProgress, dataError } = useApp();
  const needsDesktopSetup = isDesktop() && !settings.onboardingDone;

  useEffect(() => {
    // The inline boot screen in index.html covers the webview's first paint.
    document.getElementById("boot")?.remove();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    if (needsDesktopSetup && route.page !== "setup") navigate("setup");
  }, [navigate, route.page, needsDesktopSetup]);

  if (dataLoading) return <LoadingScreen progress={dataProgress} />;
  if (dataError || !dataset) return <ErrorScreen message={dataError ?? "The Forever dataset could not be loaded."} />;
  if (route.page === "setup" || needsDesktopSetup) return <SetupPage />;

  return (
    <>
      <Layout>
        {route.page === "dashboard" && <DashboardPage />}
        {route.page === "new" && <NewGuidePage key="new" />}
        {route.page === "regenerate" && <NewGuidePage key={route.id} regenerateId={route.id} />}
        {route.page === "guides" && <GuidesPage />}
        {route.page === "guide" && <GuidePage id={route.id} />}
        {route.page === "reputation" && <ReputationPage />}
        {route.page === "addon" && <AddonPage />}
        {route.page === "settings" && <SettingsPage />}
      </Layout>
      <Toasts />
    </>
  );
}

function LoadingScreen({ progress }: { progress: number }) {
  return (
    <div className="loading-screen">
      <div className="loading-mark">
        <Compass size={34} strokeWidth={1.5} />
      </div>
      <h1>Quest Relay</h1>
      <p className="muted">Loading the world, quests and maps…</p>
      <div className="progress-track wide">
        <div className="progress-fill" style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }} />
      </div>
      <span className="loading-percent">{Math.max(4, Math.round(progress * 100))}%</span>
    </div>
  );
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="loading-screen">
      <div className="loading-mark error">
        <Compass size={34} strokeWidth={1.5} />
      </div>
      <h1>Could not start</h1>
      <p className="muted">{message}</p>
      <p className="muted small">Run <code>npm run data</code> to rebuild the Forever dataset, then reload.</p>
    </div>
  );
}
