/** A pressed word: what it means here, and saving it. */
import { BookmarkPlus, Check, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ApiError } from "@/lib/api";
import { t } from "@/lib/i18n";
import { ask, said } from "@/lib/practice";

interface Found { word: string; meaning: string; example: string }
export function WordDialog({ chat, target, message, word, onSpeak, onClose }: { chat: string; target: string; message: string; word: string; onSpeak?: (text: string) => void; onClose: () => void }) {
  const [w, setW] = useState<Found | null>(null), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  useEffect(() => { let on = true; ask<Found>(`/api/chats/${chat}/word`, { message, word }).then((r) => { if (on) setW(r); }, (e) => { if (on) setError(said(e)); }); return () => { on = false; }; }, [chat, message, word]);
  const save = async () => { try { await api("POST", "/api/words", { ...w, target }); setSaved(true); } catch (e) { if (e instanceof ApiError && e.code === "exists") setSaved(true); else setError(said(e)); } };
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
    <DialogHeader className="text-left"><DialogTitle className="flex items-center gap-2 pr-8 text-xl wrap-anywhere" translate="no">{w?.word ?? word}{onSpeak && <Button size="icon" variant="ghost" className="size-8" aria-label={t("Listen")} title={t("Listen")} onClick={() => onSpeak(w?.word ?? word)}><Volume2 /></Button>}</DialogTitle>
      <DialogDescription className="text-base text-foreground" translate="no">{w ? w.meaning : error ? "" : <span className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t("Looking it up…")}</span>}</DialogDescription></DialogHeader>
    {w?.example && <p className="text-sm text-muted-foreground italic" translate="no">{w.example}</p>}
    <ErrorText msg={error} />
    <DialogFooter className="flex-row justify-end gap-2"><Button variant="ghost" onClick={onClose}>{t("Close")}</Button>
      <Button disabled={!w || saved} onClick={() => void save()}>{saved ? <Check /> : <BookmarkPlus />}{saved ? t("Saved") : t("Save word")}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
