import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { BotonAccion } from "@/shared/components/buttons/ActionButton";
import { useIdioma } from "@/shared/i18n";

/** Tamaño de página de los listados del panel. Único lugar donde se define. */
export const REGISTROS_POR_PAGINA = 5;

/** Si la página actual queda fuera de rango (se borró o se filtró el último
 *  registro), pasa a la última válida. Devuelve la página que se debe mostrar. */
export function usePaginaValida(page: number, setPage: (pagina: number) => void, total: number, porPagina: number): number {
  const ultima = Math.max(1, Math.ceil(total / porPagina));
  useEffect(() => {
    // Con total 0 no se toca: puede ser que la lista aún esté cargando.
    if (total > 0 && page > ultima) setPage(ultima);
  }, [page, setPage, total, ultima]);
  return Math.min(Math.max(page, 1), ultima);
}

/** Navegación y conteo de registros, con cinco por página. */
export function PaginadorGrande({
  pagina,
  total,
  onCambiar,
}: {
  /** Página actual, desde 1. */
  pagina: number;
  /** Total de registros (no de páginas). */
  total: number;
  onCambiar: (pagina: number) => void;
}) {
  const { t } = useIdioma();
  const ref = useRef<HTMLElement>(null);
  const paginas = Math.max(1, Math.ceil(total / REGISTROS_POR_PAGINA));
  // Un filtro o una búsqueda cambian el total: se suelta el alto reservado.
  useEffect(() => {
    const cuerpo = ref.current?.parentElement?.querySelector<HTMLElement>(".pn-hoja__cuerpo, .pn-lista");
    if (cuerpo) cuerpo.style.minHeight = "";
  }, [total]);
  if (total === 0) return null;

  const cuenta = total === 1 ? t("comun.unRegistro") : t("comun.registros", { total });
  /** Cambia de página SIN mover la vista: antes se llamaba scrollIntoView sobre la
   *  lista y la página saltaba hacia abajo, tapando el título bajo el encabezado
   *  fijo. El foco se queda en el botón pulsado (para seguir con el teclado); el
   *  cambio se anuncia con la región aria-live de «Página X de Y». */
  const ir = (destino: number) => {
    const caja = ref.current;
    // Reserva el alto actual de la lista para que una página con menos filas
    // (la última) no suba el paginador ni cambie el alto de la página.
    const cuerpo = caja?.parentElement?.querySelector<HTMLElement>(".pn-hoja__cuerpo, .pn-lista");
    if (cuerpo) cuerpo.style.minHeight = `${Math.max(cuerpo.offsetHeight, parseFloat(cuerpo.style.minHeight) || 0)}px`;
    onCambiar(destino);
    // Si el botón pulsado queda deshabilitado (primera o última página), el
    // navegador suelta el foco: pasa al otro botón, sin desplazar la vista.
    requestAnimationFrame(() => {
      const activo = document.activeElement as HTMLButtonElement | null;
      if (activo && caja?.contains(activo) && !activo.disabled) return;
      caja?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    });
  };

  return (
    <nav ref={ref} className="pn-paginador" aria-label={t("comun.paginacion")}>
      {paginas > 1 && (
        <BotonAccion icono={ChevronLeft} disabled={pagina <= 1} onClick={() => ir(pagina - 1)}>
          {t("comun.anteriores")}
        </BotonAccion>
      )}
      <span className="pn-paginador__info" aria-live="polite">
        {paginas > 1 ? `${t("comun.pagina", { pagina, paginas })} · ${cuenta}` : cuenta}
      </span>
      {paginas > 1 && (
        <BotonAccion disabled={pagina >= paginas} onClick={() => ir(pagina + 1)}>
          {t("comun.siguientes")}
          <ChevronRight size={22} aria-hidden="true" />
        </BotonAccion>
      )}
    </nav>
  );
}
