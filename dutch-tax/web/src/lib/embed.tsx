/** Set when Dutch Tax Helper runs as a module inside another app (e.g. My Finances). The host then
 *  owns the theme, privacy button, toasts, What's new and the URL; the module leaves those out. */
import { createContext, useContext } from "react";
export const EmbedCtx = createContext(false);
export const useEmbedded = () => useContext(EmbedCtx);
