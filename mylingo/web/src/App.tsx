import { BookOpen, MessagesSquare, Sparkles, Trophy } from "lucide-react";
import { LanguageProvider, t } from "@/lib/i18n";
import { AddButton, AppShell, requestAdd, type NavEntry } from "@/components/kit/app-shell";
import { WhatsNewPage } from "@/components/kit/whats-new";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate, useAuth } from "./lib/auth";
import { CrumbsProvider, useCrumbState } from "./lib/crumbs";
import { Router, useNav, type View } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import ChatScreen from "./views/Chat";
import Chats from "./views/Chats";
import Practise from "./views/Practise";
import ProgressScreen from "./views/Progress";
import Settings from "./views/Settings";
import Words from "./views/Words";

const NAV: NavEntry[] = [{ id: "practise", label: "Practise", icon: Sparkles }, { id: "chats", label: "Conversations", icon: MessagesSquare }, { id: "words", label: "Words", icon: BookOpen }, { id: "progress", label: "Progress", icon: Trophy }];
const SCREENS: Record<View, (p: { id: string }) => React.JSX.Element | null> = { practise: Practise, chats: Chats, chat: ChatScreen, words: Words, progress: ProgressScreen, settings: Settings, whatsnew: WhatsNewPage };

function Shell() {
  const { view, id, go, nonce } = useNav();
  const { user, signOut } = useAuth();
  const { crumbs } = useCrumbState();
  const Screen = SCREENS[view], inWords = view === "words";
  return <AppShell nav={NAV} view={view} go={go} crumbs={view === "chat" ? crumbs ?? [] : undefined} activeNav={view === "chat" ? "chats" : undefined} user={user} onSignOut={() => void signOut()}
    add={<AddButton label={inWords ? t("Add a word") : t("Make a roleplay")} onClick={() => { go(inWords ? "words" : "practise"); requestAdd(); }} />}>
    <Screen key={`${view}-${id}-${nonce}`} id={id} />
  </AppShell>;
}

export default function App() {
  return <LanguageProvider><ThemeProvider><TooltipProvider><ToastProvider><Router><AuthGate><CrumbsProvider><Shell /></CrumbsProvider></AuthGate></Router></ToastProvider></TooltipProvider></ThemeProvider></LanguageProvider>;
}
