import { type Rol, AREAS_MATRIZ, KEY, frasePermisos, textoPersonas } from "@/features/roles/utils/roles";
import { EstadoPill } from "@/shared/components/panel/StatusPill";
import { DatosDetalle, VentanaDetalle } from "@/shared/components/panel/DetailData";
import { BotonAccion } from "@/shared/components/buttons/ActionButton";

// ── Ver qué puede hacer un cargo ──────────────────────────────────────
export function DetalleCargo({ rol, onClose, onIrAEmpleados, puedeCambiar }: {
  rol: Rol;
  onClose: () => void;
  onIrAEmpleados?: () => void;
  puedeCambiar: boolean;
}) {
  const personas = rol.usuariosAsignados ?? 0;
  return (
    <VentanaDetalle
      onCerrar={onClose}
      titulo={`Cargo: ${rol.nombre}`}
      estado={<EstadoPill tono={rol.activo ? "verde" : "gris"}>{rol.activo ? "Encendido" : "Apagado"}</EstadoPill>}
    >
          <div className="pn-ventana__col">
            <section className="pn-seccion">
              <h2>Qué puede hacer</h2>
              {AREAS_MATRIZ.map(({ modulo, subs }) => (
                <div key={modulo} style={{ marginTop: "0.875rem" }}>
                  <p className="pn-resumen__area">{modulo}</p>
                  <div className="pn-permisos">
                    {subs.map(sub => {
                      const perms = rol.accesos[KEY(modulo, sub)] ?? [];
                      const n = perms.length;
                      return (
                        <div key={sub} className={`pn-permisos__fila${n === 0 ? " pn-permisos__fila--no" : ""}`}>
                          <strong>{sub}</strong>
                          <span>{n === 0 ? "No puede hacer nada aquí" : frasePermisos(perms)}</span>
                          <EstadoPill tono={n === 0 ? "gris" : "verde"}>
                            {n === 0 ? "No" : `${n} ${n === 1 ? "acción" : "acciones"}`}
                          </EstadoPill>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          </div>

          <div className="pn-ventana__col">
            {rol.descripcion && <DatosDetalle datos={[{ etiqueta: "Para qué sirve", valor: rol.descripcion }]} />}
            <aside className="pn-seccion">
              <h2>Quiénes lo tienen</h2>
              <p className="pn-seccion__ayuda">{textoPersonas(personas)}</p>
              {onIrAEmpleados && (
                <BotonAccion variante="normal" onClick={() => { onClose(); onIrAEmpleados(); }}>
                  Ir a Empleados
                </BotonAccion>
              )}
            </aside>
            {puedeCambiar && rol.activo && (
              <p className="pn-campo__ayuda">
                Para cambiar lo que puede hacer, primero apágalo desde la lista de cargos.
              </p>
            )}
          </div>
    </VentanaDetalle>
  );
}
