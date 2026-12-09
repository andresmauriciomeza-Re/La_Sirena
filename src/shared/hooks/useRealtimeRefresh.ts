import { useEffect, useRef } from "react";
import { escucharCambiosTiempoReal } from "@/shared/services/tiempoReal";

export function useRealtimeRefresh(
  recursos: readonly string[],
  recargar: () => void | Promise<void>,
  activo = true,
) {
  const recargarRef = useRef(recargar);
  recargarRef.current = recargar;
  const claveRecursos = recursos.join("|");

  useEffect(() => {
    if (!activo) return;
    const permitidos = new Set(claveRecursos.split("|"));
    let temporizador: ReturnType<typeof setTimeout> | null = null;
    let enCurso = false;
    let pendiente = false;

    const ejecutar = async () => {
      if (enCurso) {
        pendiente = true;
        return;
      }
      enCurso = true;
      try {
        await recargarRef.current();
      } finally {
        enCurso = false;
        if (pendiente) {
          pendiente = false;
          programar();
        }
      }
    };
    const programar = () => {
      if (temporizador) clearTimeout(temporizador);
      temporizador = setTimeout(() => {
        temporizador = null;
        void ejecutar();
      }, 250);
    };
    const dejarDeEscuchar = escucharCambiosTiempoReal((cambio) => {
      if (cambio.recurso === null || permitidos.has(cambio.recurso)) programar();
    });

    return () => {
      dejarDeEscuchar();
      if (temporizador) clearTimeout(temporizador);
    };
  }, [activo, claveRecursos]);
}
