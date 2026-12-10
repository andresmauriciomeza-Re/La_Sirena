import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  CircleAlert,
  CircleCheck,
  Package,
  ShoppingBag,
  ShoppingCart,
} from "lucide-react";
import "./NotificationsBell.css";
import type { Screen } from "@/shared/utils/screen";
import { useIdioma } from "@/shared/i18n";
import {
  contarNotificacionesNoLeidasWeb,
  listarNotificacionesWeb,
  marcarNotificacionWebLeida,
  marcarTodasNotificacionesWebLeidas,
  type NotificacionWeb,
} from "@/shared/services/notificationsApi";
import { escucharCambiosTiempoReal } from "@/shared/services/tiempoReal";

const PANTALLA_POR_MODULO: Record<string, Screen> = {
  Ventas: "ventas-pedidos",
  Insumos: "supplies",
  "Orden de Producción": "production-orders",
};

function formatearFechaNotificacion(fecha: string | null | undefined, idioma: string) {
  if (typeof fecha !== "string" || !fecha.trim()) return null;
  const fechaValida = new Date(fecha);
  if (Number.isNaN(fechaValida.getTime())) return null;
  return {
    texto: fechaValida.toLocaleString(idioma === "en" ? "en-US" : "es-CO", {
      dateStyle: "short",
      timeStyle: "short",
    }),
    valor: fechaValida.toISOString(),
  };
}

function IconoNotificacion({ tipo }: { tipo: string }) {
  if (tipo.startsWith("stock_")) return <Package size={18} aria-hidden="true" />;
  if (tipo === "venta_nueva") return <ShoppingBag size={18} aria-hidden="true" />;
  if (tipo === "pedido_nuevo") return <ShoppingCart size={18} aria-hidden="true" />;
  if (tipo === "pedido_cancelado") return <CircleAlert size={18} aria-hidden="true" />;
  return <CircleCheck size={18} aria-hidden="true" />;
}

function mensajeTraducido(
  notificacion: NotificacionWeb,
  idioma: string,
  t: (clave: string, variables?: Record<string, string | number>) => string,
) {
  if (idioma === "es") return notificacion.mensaje;
  const referencia = notificacion.idReferencia ?? "";
  if (notificacion.tipo === "pedido_nuevo") {
    return t("notificaciones.mensaje.pedidoNuevo", { id: referencia });
  }
  if (notificacion.tipo === "venta_nueva") {
    return t("notificaciones.mensaje.ventaNueva", { id: referencia });
  }
  if (notificacion.tipo === "pedido_cancelado") {
    return t("notificaciones.mensaje.pedidoCancelado", { id: referencia });
  }
  if (notificacion.tipo === "pedido_cambio") {
    return t("notificaciones.mensaje.pedidoCambio", { id: referencia });
  }
  if (notificacion.tipo === "stock_agotado") {
    const nombre = notificacion.mensaje.replace(/ se agotó\.$/, "");
    return t("notificaciones.mensaje.stockAgotado", { nombre });
  }
  if (notificacion.tipo === "stock_bajo" || notificacion.tipo === "stock_minimo") {
    const coincidencia = notificacion.mensaje.match(/^(.+):\s*(.+?)\s+\(mínimo\s+(.+)\)\.$/);
    if (coincidencia) {
      return t(
        notificacion.tipo === "stock_minimo"
          ? "notificaciones.mensaje.stockMinimo"
          : "notificaciones.mensaje.stockBajo",
        { nombre: coincidencia[1], cantidad: coincidencia[2], minimo: coincidencia[3] },
      );
    }
  }
  return notificacion.mensaje;
}

export function NotificationsBell({ navigate }: { navigate: (screen: Screen) => void }) {
  const { idioma, t, tf } = useIdioma();
  const [abierto, setAbierto] = useState(false);
  const [notificaciones, setNotificaciones] = useState<NotificacionWeb[]>([]);
  const [noLeidas, setNoLeidas] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const contenedorRef = useRef<HTMLDivElement>(null);
  const idsNotificacionesAnterioresRef = useRef<Set<string> | null>(null);
  const [versionAnimacionCampana, setVersionAnimacionCampana] = useState(0);

  const actualizar = useCallback(async (signal?: AbortSignal) => {
    try {
      const [lista, cantidad] = await Promise.all([
        listarNotificacionesWeb(signal),
        contarNotificacionesNoLeidasWeb(signal),
      ]);
      if (signal?.aborted) return;
      const idsAnteriores = idsNotificacionesAnterioresRef.current;
      if (idsAnteriores !== null && lista.some((notificacion) =>
        !notificacion.leida && !idsAnteriores.has(String(notificacion.id)))) {
        setVersionAnimacionCampana((version) => version + 1);
      }
      idsNotificacionesAnterioresRef.current = new Set(lista.map((notificacion) => String(notificacion.id)));
      setNotificaciones(lista);
      setNoLeidas(cantidad);
      setError("");
    } catch (error) {
      if (signal?.aborted) return;
      setError(error instanceof Error ? error.message : t("notificaciones.error"));
    } finally {
      if (!signal?.aborted) setCargando(false);
    }
  }, [t]);

  useEffect(() => {
    const controlador = new AbortController();
    void actualizar(controlador.signal);
    const dejarDeEscuchar = escucharCambiosTiempoReal((cambio) => {
      if (cambio.recurso === "notificaciones" || cambio.recurso === "permisos" || cambio.recurso === null) {
        void actualizar(controlador.signal);
      }
    });
    return () => {
      controlador.abort();
      dejarDeEscuchar();
    };
  }, [actualizar]);

  useEffect(() => {
    if (!abierto) return;
    const cerrarAlHacerClicAfuera = (evento: PointerEvent) => {
      if (!contenedorRef.current?.contains(evento.target as Node)) setAbierto(false);
    };
    const cerrarConEscape = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
    };
    document.addEventListener("pointerdown", cerrarAlHacerClicAfuera);
    document.addEventListener("keydown", cerrarConEscape);
    return () => {
      document.removeEventListener("pointerdown", cerrarAlHacerClicAfuera);
      document.removeEventListener("keydown", cerrarConEscape);
    };
  }, [abierto]);

  const marcarTodas = async () => {
    try {
      await marcarTodasNotificacionesWebLeidas();
      await actualizar();
    } catch (error) {
      setError(error instanceof Error ? error.message : t("notificaciones.error"));
    }
  };

  const seleccionar = async (notificacion: NotificacionWeb) => {
    if (!notificacion.leida) {
      try {
        await marcarNotificacionWebLeida(notificacion.id);
        await actualizar();
      } catch (error) {
        setError(error instanceof Error ? error.message : t("notificaciones.error"));
        return;
      }
    }
    setAbierto(false);
    const pantalla = PANTALLA_POR_MODULO[notificacion.modulo];
    if (pantalla) navigate(pantalla);
  };

  return (
    <div className="relative" ref={contenedorRef}>
      <button
        type="button"
        className="pn-header__btn relative"
        aria-label={t("notificaciones.abrir", { cantidad: noLeidas })}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        onClick={() => setAbierto((valor) => !valor)}
      >
        <Bell
          key={versionAnimacionCampana}
          size={22}
          className={noLeidas > 0 ? "notification-bell-icon notification-bell-icon--active" : "notification-bell-icon"}
          aria-hidden="true"
        />
        {noLeidas > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-5 text-white">
            {noLeidas > 99 ? "99+" : noLeidas}
          </span>
        )}
      </button>
      {abierto && (
        <section
          role="dialog"
          aria-label={t("notificaciones.titulo")}
          className="absolute right-0 top-full z-[70] mt-2 flex max-h-[min(34rem,calc(100vh-6rem))] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground shadow-xl"
        >
          <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2 className="font-semibold">{t("notificaciones.titulo")}</h2>
            {noLeidas > 0 && (
              <button
                type="button"
                onClick={() => void marcarTodas()}
                className="text-right text-xs font-medium text-primary hover:underline"
              >
                {t("notificaciones.marcarTodas")}
              </button>
            )}
          </header>
          {error && (
            <p role="alert" className="border-b border-border px-4 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          {cargando ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t("notificaciones.cargando")}
            </p>
          ) : notificaciones.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t("notificaciones.vacias")}
            </p>
          ) : (
            <ul className="overflow-y-auto">
              {notificaciones.map((notificacion) => {
                const fecha = formatearFechaNotificacion(notificacion.fechaCreacion, idioma);
                return (
                  <li key={notificacion.id}>
                    <button
                      type="button"
                      onClick={() => void seleccionar(notificacion)}
                      className={`flex w-full items-start gap-3 border-b border-border px-4 py-3 text-left transition-colors hover:bg-muted/70 ${
                        notificacion.leida ? "bg-background" : "bg-red-50/70 dark:bg-red-950/25"
                      }`}
                    >
                      <span className={`mt-0.5 shrink-0 ${notificacion.leida ? "text-muted-foreground" : "text-primary"}`}>
                        <IconoNotificacion tipo={notificacion.tipo} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${notificacion.leida ? "font-medium" : "font-bold"}`}>
                          {tf(notificacion.titulo)}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {mensajeTraducido(notificacion, idioma, t)}
                        </span>
                        <time
                          className="mt-1 block text-xs text-muted-foreground"
                          dateTime={fecha?.valor}
                        >
                          {fecha?.texto ?? "—"}
                        </time>
                      </span>
                      {!notificacion.leida && (
                        <span className="mt-2 size-2 shrink-0 rounded-full bg-red-600" aria-label={t("notificaciones.noLeida")} />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
