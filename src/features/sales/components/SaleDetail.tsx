import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Clock, FileText, Printer, ZoomIn } from "lucide-react";
import { BotonAccion } from "@/shared/components/buttons/ActionButton";
import { DatosDetalle, Historial } from "@/shared/components/panel/DetailData";
import { EstadoPill, type TonoPill } from "@/shared/components/panel/StatusPill";
import { esComprobantePdf, mimeComprobanteDeReferencia } from "@/shared/utils/receipt";
import { formatearFechaHora, formatearHora } from "@/shared/utils/time";
import { PagoPill } from "@/features/sales/components/PaymentPill";
import { esReferenciaComprobantePrivado, obtenerComprobanteAutorizado, type ResumenPagosVenta } from "@/features/sales/services/salesApi";
import { etiquetaEstadoVenta, fmtCOP, VENTA_STATUS_LABEL, type Venta } from "@/features/sales/utils/sales";
import { obtenerToken } from "@/shared/services/authService";
import { useAuth } from "@/shared/contexts/AuthContext";

const PRODUCTOS_POR_PAGINA = 5;

function ProductosVenta({ venta }: { venta: Venta }) {
  const [pagina, setPagina] = useState(1);
  const items = venta.detalle ?? [];
  const totalPaginas = Math.max(1, Math.ceil(items.length / PRODUCTOS_POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const inicio = (paginaActual - 1) * PRODUCTOS_POR_PAGINA;
  const fin = Math.min(inicio + PRODUCTOS_POR_PAGINA, items.length);

  return (
    <section className="pn-seccion pn-vdet__productos">
      <h2 id="venta-productos">Productos</h2>
      {items.length > 0 ? (
        <>
          <table className="pn-vdet__tabla" role="table" aria-labelledby="venta-productos">
            <colgroup><col className="pn-vdet__col-producto" /><col /><col /><col /></colgroup>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">Producto</th>
                <th scope="col" role="columnheader">Cantidad</th>
                <th scope="col" role="columnheader">Precio unitario</th>
                <th scope="col" role="columnheader">Subtotal</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {items.slice(inicio, fin).map((item, i) => {
                const esPizza = item.tamaño === "Mediana" || item.tamaño === "Grande";
                return (
                  <tr key={inicio + i} role="row">
                    <th scope="row" role="rowheader">
                      {item.nombre}
                      {esPizza && <span>{item.tamaño}</span>}
                    </th>
                    <td role="cell">
                      <span className="pn-vdet__etiqueta-celda" aria-hidden="true">Cantidad</span>
                      {esPizza ? `${item.cantidad} ${item.cantidad === 1 ? "porción" : "porciones"}` : item.cantidad}
                    </td>
                    <td role="cell">
                      <span className="pn-vdet__etiqueta-celda" aria-hidden="true">Unitario</span>
                      {fmtCOP(item.precio)}
                    </td>
                    <td role="cell">
                      <span className="pn-vdet__etiqueta-celda" aria-hidden="true">Subtotal</span>
                      {fmtCOP(item.precio * item.cantidad)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="pn-vdet__pie-productos">
            {totalPaginas > 1 && (
              <nav className="pn-vdet__paginar" aria-label="Páginas de productos">
                <button type="button" aria-label="Productos anteriores" disabled={paginaActual === 1} onClick={() => setPagina(paginaActual - 1)}>
                  <ChevronLeft aria-hidden="true" />
                </button>
                <span aria-live="polite">{inicio + 1}–{fin} de {items.length}</span>
                <button type="button" aria-label="Productos siguientes" disabled={paginaActual === totalPaginas} onClick={() => setPagina(paginaActual + 1)}>
                  <ChevronRight aria-hidden="true" />
                </button>
              </nav>
            )}
            <p>Subtotal de productos <strong>{fmtCOP(items.reduce((suma, item) => suma + item.precio * item.cantidad, 0))}</strong></p>
          </div>
        </>
      ) : <p>{venta.productos}</p>}
    </section>
  );
}

export interface ContenidoComprobante {
  src?: string;
  blob?: Blob;
  mimeType?: string;
}

export function ComprobanteDetalle({ url, etiqueta = "Comprobante", onAmpliar }: {
  url: string;
  etiqueta?: string;
  onAmpliar: (contenido: ContenidoComprobante) => void;
}) {
  const { isLoggedIn, loggedInUserId } = useAuth();
  const [contenido, setContenido] = useState<ContenidoComprobante | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const urlTemporalRef = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let vigente = true;
    urlTemporalRef.current = null;
    setContenido(null);
    setCargando(true);
    setError(false);

    if (!esReferenciaComprobantePrivado(url)) {
      const mimeType = mimeComprobanteDeReferencia(url);
      setContenido({ src: url, mimeType });
      setCargando(false);
      return () => controller.abort();
    }

    const token = isLoggedIn ? obtenerToken() : null;
    if (!token) {
      setError(true);
      setCargando(false);
      return () => controller.abort();
    }

    void obtenerComprobanteAutorizado(url, token, controller.signal)
      .then(({ blob, mimeType }) => {
        if (!vigente) return;
        const src = URL.createObjectURL(blob);
        urlTemporalRef.current = src;
        setContenido({ src, blob, mimeType });
        setCargando(false);
      })
      .catch(() => {
        if (!vigente || controller.signal.aborted) return;
        setError(true);
        setCargando(false);
      });

    return () => {
      vigente = false;
      controller.abort();
      if (urlTemporalRef.current) URL.revokeObjectURL(urlTemporalRef.current);
      urlTemporalRef.current = null;
    };
  }, [url, isLoggedIn, loggedInUserId]);

  const pdf = contenido ? esComprobantePdf(contenido.src ?? url, contenido.mimeType) : false;
  if (cargando) return <p role="status" className="pn-vdet__nota">Cargando comprobante…</p>;
  if (error || !contenido) return <p role="status" className="pn-vdet__nota">Este comprobante no está disponible para su visualización.</p>;
  return (
    <button
      type="button"
      aria-label={`Ampliar ${etiqueta.toLowerCase()}`}
      className="pn-vdet__foto"
      onClick={() => onAmpliar(contenido)}
    >
      {pdf ? (
        <span className="flex h-28 items-center justify-center gap-2"><FileText aria-hidden="true" /> PDF</span>
      ) : (
        <img
          src={contenido.src}
          alt=""
          onError={() => {
            if (urlTemporalRef.current) URL.revokeObjectURL(urlTemporalRef.current);
            urlTemporalRef.current = null;
            setContenido(null);
            setError(true);
          }}
        />
      )}
      <span><ZoomIn aria-hidden="true" /> Ampliar</span>
    </button>
  );
}

export function DetalleVenta({ venta, tono, cuentaRegresiva, mostrarResumenPagos, resumenPagos, pagos, acciones, onVolver, onFactura }: {
  venta: Venta;
  tono: TonoPill;
  cuentaRegresiva?: string;
  mostrarResumenPagos: boolean;
  resumenPagos: ResumenPagosVenta | null;
  pagos?: ReactNode;
  acciones?: ReactNode;
  onVolver: () => void;
  onFactura?: () => void;
}) {
  const detalleRef = useRef<HTMLElement>(null);
  const accionesRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    detalleRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section className="pn-vdet" aria-labelledby="venta-detalle-titulo" ref={detalleRef} tabIndex={-1}>
      <header className="pn-vdet__cab">
        <BotonAccion icono={ArrowLeft} onClick={onVolver}>Volver a la lista</BotonAccion>
        <div className="pn-vdet__identidad">
          <h1 id="venta-detalle-titulo">Pedido #{venta.id}</h1>
          <EstadoPill tono={tono}>{etiquetaEstadoVenta(venta)}</EstadoPill>
        </div>
        <p className="pn-vdet__fecha"><CalendarDays aria-hidden="true" /> {formatearFechaHora(venta.fecha)}</p>
        {onFactura && <BotonAccion className="pn-vdet__atajo" icono={Printer} onClick={onFactura}>Factura</BotonAccion>}
        {acciones && (
          <BotonAccion className="pn-vdet__atajo" onClick={() => accionesRef.current?.focus()}>Ir a las acciones</BotonAccion>
        )}
      </header>

      <div className="pn-vdet__cuerpo">
        <div className="pn-vdet__col">
          <section className="pn-seccion">
            <h2>Datos del pedido</h2>
            <DatosDetalle datos={[
              { etiqueta: "Origen", valor: venta.ventaLocal ? "Venta del local" : "Pedido de la página" },
              ...(venta.horaRecogida ? [{ etiqueta: "Hora de recogida", valor: formatearHora(venta.horaRecogida) }] : []),
              ...(cuentaRegresiva ? [{ etiqueta: "Tiempo restante", valor: <span className="pn-vdet__fecha"><Clock aria-hidden="true" /> {cuentaRegresiva}</span> }] : []),
            ]} />
          </section>
          <ProductosVenta venta={venta} />
          {!!venta.historial?.length && (
            <section className="pn-seccion pn-vdet__historial">
              <h2>Historial del pedido</h2>
              <Historial pasos={venta.historial.map((paso) => ({
                titulo: VENTA_STATUS_LABEL[paso.estado], hora: formatearHora(paso.hora), hecho: true,
              }))} />
            </section>
          )}
        </div>
        <div className="pn-vdet__col">
          <section className="pn-seccion">
            <h2>Cliente</h2>
            <DatosDetalle datos={[
              { etiqueta: "Nombre", valor: venta.usuario },
              ...(venta.documento ? [{ etiqueta: "Documento", valor: venta.documento }] : []),
            ]} />
          </section>
          <section className="pn-seccion pn-vdet__resumen">
            <div className="pn-vdet__cab-resumen">
              <h2>Resumen del pago</h2>
              {venta.metodoPago ? <PagoPill metodo={venta.metodoPago} /> : <span className="pn-vdet__nota">Método de pago sin registrar</span>}
            </div>
            <dl className="pn-vdet__cuentas" aria-live={mostrarResumenPagos ? "polite" : undefined}>
              <div><dt>Total de la venta</dt><dd>{fmtCOP(resumenPagos?.total ?? venta.total)}</dd></div>
              {mostrarResumenPagos && (
                <>
                  <div><dt>Recibido</dt><dd>{resumenPagos ? fmtCOP(resumenPagos.recibido) : "—"}</dd></div>
                  <div data-falta={!!resumenPagos && resumenPagos.falta > 0}><dt>Saldo pendiente</dt><dd>{resumenPagos ? fmtCOP(resumenPagos.falta) : "—"}</dd></div>
                </>
              )}
            </dl>
          </section>
          {pagos}
          {acciones && (
            <section className="pn-seccion pn-vdet__decision" aria-labelledby="venta-acciones" tabIndex={-1} ref={accionesRef}>
              <h2 id="venta-acciones">Acciones de verificación</h2>
              {acciones}
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
