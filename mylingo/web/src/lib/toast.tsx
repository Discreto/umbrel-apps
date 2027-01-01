import { toast as sonner } from "sonner";
import { Toaster } from "@/components/ui/sonner";

/** Toasts are shadcn's Sonner. Same call shape as before: toast(message, isError). */
export const notify = (msg: string, error = false) => (error ? sonner.error(msg) : sonner.success(msg));
export const useToast = () => notify;
export function ToastProvider({ children }: { children: React.ReactNode }) {
  return <>{children}<Toaster position="bottom-right" richColors={false} offset={{ bottom: 80 }} mobileOffset={{ bottom: 80 }} /></>;
}
