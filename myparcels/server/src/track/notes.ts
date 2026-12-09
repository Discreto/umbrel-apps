/** MyParcels' phone notes (sent through the shared notify.ts): a package whose status changed. */
import type { Note } from "../notify.js";

const TEXT: Record<"en" | "pt", Record<string, string>> = {
  en: { InTransit: "On its way", OutForDelivery: "Out for delivery today", AvailableForPickup: "Ready to pick up", Delivered: "Delivered", DeliveryFailure: "Delivery failed", Exception: "Problem with the delivery" },
  pt: { InTransit: "A caminho", OutForDelivery: "Sai hoje para entrega", AvailableForPickup: "Pronta para levantar", Delivered: "Entregue", DeliveryFailure: "A entrega falhou", Exception: "Problema com a entrega" },
};
/** The note for a package whose status changed. */
export function noteFor(p: { name: string; carrier: string; latest: string }, status: string, lang: "en" | "pt"): Note {
  const head = TEXT[lang][status] ?? status;
  return {
    title: `${head}: ${p.name}`.slice(0, 200),
    message: [p.carrier, p.latest].filter(Boolean).join(" · ") || head,
    tags: [status === "Delivered" ? "white_check_mark" : status === "DeliveryFailure" || status === "Exception" ? "warning" : "package"],
    priority: status === "OutForDelivery" || status === "DeliveryFailure" || status === "Exception" ? 4 : 3,
  };
}
