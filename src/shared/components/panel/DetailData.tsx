import { useEffect, useId, type ReactNode } from "react";
import { motion } from "motion/react";
import { BotonAccion } from "@/shared/components/buttons/ActionButton";
import { VentanaAccesible } from "@/shared/components/panel/ConfirmDialog";

/** Ventana de «Ver detalle», encima del listado: cabecera con título y
 *  «Cerrar», cuerpo en columnas (`.pn-ventana__col`) y pie solo si hay
 *  acciones propias. A ≤820px ocupa la pantalla completa (panel.css). */
export function VentanaDetalle({
  titulo, subtitulo, estado, icono, aviso, pie, onCerrar, ancho, unaColumna = false, className = "", children,
}: {
  titulo: ReactNode;
  subtitulo?: ReactNode;
  /** Pastillas junto al título. */
  estado?: ReactNode;
  /** Foto o dibujo a la izquierda del título. */
  icono?: ReactNode;
  /** Aviso fijo a todo el ancho, entre la cabecera y el cuerpo. */
  aviso?: ReactNode;
  pie?: ReactNode;
  onCerrar: () => void;
  /** Ancho máximo en px; por defecto 1152. */
  ancho?: number;
  unaColumna?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const idTitulo = useId();

  // El listado de atrás no se desplaza y conserva su posición.
  useEffect(() => {
    const previo = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previo; };
  }, []);

  return (
    <VentanaAccesible onCerrar={onCerrar} etiquetadoPor={idTitulo} className="pn-ventana-fondo fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto">
      <motion.div initial={{ scale: .95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: .95, opacity: 0 }} transition={{ duration: .15 }}
        className={`pn-ventana bg-card rounded-2xl w-full shadow-2xl border border-border flex flex-col ${className}`}
        style={{ maxWidth: ancho }}>
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-border">
          <div className="flex items-center gap-4 min-w-0">
            {icono}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 id={idTitulo} className="pn-ventana__titulo">{titulo}</h2>
                {estado}
              </div>
              {subtitulo && <p className="pn-ventana__subtitulo">{subtitulo}</p>}
            </div>
          </div>
          <BotonAccion data-foco-inicial variante="normal" onClick={onCerrar}>Cerrar</BotonAccion>
        </div>
        {aviso && <div className="pn-ventana__aviso">{aviso}</div>}
        <div className={`pn-ventana__cuerpo${unaColumna ? " pn-ventana__cuerpo--una" : ""}`}>{children}</div>
        {pie && <div className="shrink-0 px-5 py-3 border-t border-border flex flex-wrap gap-3">{pie}</div>}
      </motion.div>
    </VentanaAccesible>
  );
}

/** Lista de datos en grilla: etiqueta pequeña arriba, valor en negrita. */
export function DatosDetalle({ datos }: { datos: { etiqueta: string; valor: ReactNode }[] }) {
  return (
    <dl className="pn-datos">
      {datos.map((d) => (
        <div key={d.etiqueta}>
          <dt>{d.etiqueta}</dt>
          <dd>{d.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Línea de tiempo: punto verde si ya pasó, gris si falta. */
export function Historial({
  pasos,
}: {
  pasos: { titulo: string; hora?: string; hecho: boolean }[];
}) {
  return (
    <ol className="pn-historial">
      {pasos.map((p) => (
        <li key={p.titulo} data-hecho={p.hecho}>
          <span className="pn-historial__punto" aria-hidden="true" />
          <div className="pn-historial__titulo">
            {p.titulo}
            <span className="sr-only">{p.hecho ? " (ya pasó)" : " (falta)"}</span>
          </div>
          {p.hora && <div className="pn-historial__hora">{p.hora}</div>}
        </li>
      ))}
    </ol>
  );
}
