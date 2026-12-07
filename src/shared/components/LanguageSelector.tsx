import { cn } from "@/shared/components/ui/utils";
import { useIdioma } from "@/shared/i18n";

/** Interruptor ES / EN. Usa el mismo estado, la misma función (`setIdioma`) y la
 *  misma persistencia que el antiguo desplegable (proveedor de idioma).
 *  Es el MISMO componente en el panel, la tienda y las pantallas de acceso:
 *  `className` solo posiciona o ajusta el alto (p. ej. `absolute top-3 right-3`). */
export function LanguageSelector({ className }: { className?: string }) {
  const { idioma, setIdioma, t } = useIdioma();
  const ingles = idioma === "en";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ingles}
      aria-label={t("comun.idioma.cambiar")}
      onClick={() => setIdioma(ingles ? "es" : "en")}
      className={cn(
        "relative inline-grid grid-cols-2 items-center h-11 w-[5.5rem] shrink-0 p-1 rounded-full border-2 border-[#D8CFC4] dark:border-white/30 bg-white dark:bg-card text-sm font-semibold leading-none cursor-pointer select-none transition-colors hover:bg-[#FAF6F1] dark:hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991B1B] focus-visible:ring-offset-2",
        className,
      )}
    >
      {/* Marca de la posición activa: se desliza entre ES y EN. */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-[#991B1B] shadow-sm transition-transform duration-200 motion-reduce:transition-none",
          ingles && "translate-x-full",
        )}
      />
      <span aria-hidden="true" lang="es" className={cn("relative z-10 text-center transition-colors", ingles ? "text-[#44403C] dark:text-white/80" : "text-white")}>ES</span>
      <span aria-hidden="true" lang="en" className={cn("relative z-10 text-center transition-colors", ingles ? "text-white" : "text-[#44403C] dark:text-white/80")}>EN</span>
    </button>
  );
}
