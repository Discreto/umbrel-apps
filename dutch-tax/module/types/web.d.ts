import type { JSX } from "react";

export type TaxView = "overview" | "return" | "documents" | "guide" | "settings";
export interface TaxModuleProps {
  /** Where the host mounted the tax API. Default "/api/tax". */
  apiBase?: string;
  /** Screen to open first. Default "overview". */
  initialView?: TaxView;
  /** Called when the user switches tax screens. */
  onViewChange?: (view: TaxView) => void;
  /** Show the module's own tab bar. Default true. */
  showTabs?: boolean;
  className?: string;
}
/** All tax screens in one component. Uses the host's theme (.dark), privacy mode (html.privacy-mode) and Sonner toaster. */
export declare function TaxModule(props: TaxModuleProps): JSX.Element;
export default TaxModule;
export interface TaxRelease { version: string; date: string; title: string; summary: string; items: string[] }
export declare const TAX_RELEASES: TaxRelease[];
