import { Archive as ArchiveIcon, House, Radar } from "lucide-react";
import { useEffect } from "react";
import { api } from "./lib/api";
import { LanguageProvider } from "@/lib/i18n";
import { AppShell, type NavEntry } from "@/components/kit/app-shell";
import { Notice } from "@/components/kit/blocks";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { TooltipProvider } from "@/components/ui/tooltip";
import { JobsSidebar } from "@/components/jobs-sidebar";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import Assessment from "./views/Assessment";
import Improve from "./views/Improve";
import Cvs from "./views/Cvs";
import Feed from "./views/Feed";
import Archive from "./views/Archive";
import Job from "./views/Job";
import Settings from "./views/Settings";

const NAV: NavEntry[] = [{ id: "cvs", label: "Home", icon: House }, { id: "feed", label: "Job feed", icon: Radar }, { id: "archive", label: "Archive", icon: ArchiveIcon }];
const TITLES: Record<string, string> = { jobs: "Selected jobs", job: "Selected job", assessment: "Assessment", improve: "Improve", cvs: "Home", feed: "Job feed", archive: "Archive", settings: "Settings", whatsnew: "What's new" };
const SCREENS: Record<View, (p: { id: string; id2: string }) => React.JSX.Element | null> = { jobs: Cvs, job: Job, assessment: Assessment, improve: Improve, cvs: Cvs, feed: Feed, archive: Archive, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, id, id2, go, nonce } = useNav();
  const { signOut, isAdmin } = useAuth();
  const { crumbs } = useCrumbState();
  // the night window for the job feed (00:00-06:00) follows local time: the server keeps the first admin browser's time zone
  useEffect(() => { if (isAdmin) api("PUT", "/api/jobfeed/timezone", { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }).catch(() => undefined); }, [isAdmin]);
  const Screen = SCREENS[view];
  return <AppShell nav={NAV} view={view} go={go} titles={TITLES} crumbs={view === "job" || view === "assessment" || view === "improve" ? crumbs ?? [] : undefined}
    activeNav={view === "job" || view === "assessment" || view === "improve" || view === "jobs" ? "cvs" : undefined} onSignOut={() => void signOut()}
    sidebar={{ label: "Selected jobs", render: (close) => <JobsSidebar onNavigate={close} /> }}
    banner={view === "settings" || view === "whatsnew" || view === "feed" || view === "archive" || view === "cvs" ? undefined : <Notice className="mb-6">AI scores and tips are suggestions based only on what your CV says. Check them before you use them.</Notice>}>
    <Screen key={`${view}-${id}-${id2}-${nonce}`} id={id} id2={id2} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><AuthGate><Router><CrumbsProvider><Shell /></CrumbsProvider></Router></AuthGate></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
