import api from "./api";

export interface NotificacionWeb {
  id: string | number;
  titulo: string;
  mensaje: string;
  tipo: string;
  modulo: string;
  idReferencia: string | null;
  leida: boolean;
  fechaCreacion: string;
}

export async function listarNotificacionesWeb(signal?: AbortSignal) {
  const { data } = await api.get<NotificacionWeb[]>("/notificaciones", { signal });
  return data;
}

export async function contarNotificacionesNoLeidasWeb(signal?: AbortSignal) {
  const { data } = await api.get<{ cantidad: number }>("/notificaciones/no-leidas", { signal });
  return data.cantidad;
}

export async function marcarNotificacionWebLeida(id: string | number) {
  await api.patch(`/notificaciones/${encodeURIComponent(String(id))}/leida`);
}

export async function marcarTodasNotificacionesWebLeidas() {
  await api.patch("/notificaciones/leidas");
}
