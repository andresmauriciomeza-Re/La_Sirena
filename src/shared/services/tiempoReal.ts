import { obtenerToken } from "./authService";

export interface CambioTiempoReal {
  recurso: string | null;
  id: string | null;
  ts?: number;
}

type Oyente = (cambio: CambioTiempoReal) => void;
type SesionExpirada = (mensaje: string) => void;

const oyentes = new Set<Oyente>();
const desconexiones = new Set<() => void>();
let controlador: AbortController | null = null;
let reintento: ReturnType<typeof setTimeout> | null = null;
let demoraReintento = 1000;
let generacion = 0;
let sesionExpirada: SesionExpirada | null = null;
let rechazoNotificado = false;
let manejadoresVisibilidad = false;
let conexionEstablecida = false;

function publicar(cambio: CambioTiempoReal) {
  for (const oyente of oyentes) oyente(cambio);
}

function limpiarControlador() {
  generacion += 1;
  controlador?.abort();
  controlador = null;
}

function programarReintento(espera?: number) {
  if (!desconexiones.size || document.visibilityState === "hidden" || reintento) return;
  const demora = Math.min(Math.max(espera ?? demoraReintento, 1000), 120_000);
  reintento = setTimeout(() => {
    reintento = null;
    conectar();
  }, demora);
  demoraReintento = Math.min(demora * 2, 30_000);
}

function rutaEventos() {
  const base = (import.meta.env.VITE_API_URL || `${window.location.origin}/api`).replace(/\/+$/, "");
  const url = new URL(`${base}/eventos`, window.location.href);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("La URL del flujo de eventos no es válida.");
  }
  return url;
}

function publicarMarco(marco: string) {
  let nombre = "message";
  const datos: string[] = [];
  for (const lineaOriginal of marco.split("\n")) {
    const linea = lineaOriginal.endsWith("\r") ? lineaOriginal.slice(0, -1) : lineaOriginal;
    if (!linea || linea.startsWith(":")) continue;
    if (linea.startsWith("event:")) nombre = linea.slice(6).trim();
    else if (linea.startsWith("data:")) {
      const dato = linea.slice(5);
      datos.push(dato.startsWith(" ") ? dato.slice(1) : dato);
    }
  }
  if (nombre === "conectado") {
    demoraReintento = 1000;
    if (conexionEstablecida) publicar({ recurso: null, id: null });
    conexionEstablecida = true;
  } else if (nombre === "sesion-cerrada") {
    sesionExpirada?.("Tu sesión terminó. Inicia sesión de nuevo.");
  } else if (nombre === "cambio" && datos.length) {
    try {
      const cambio = JSON.parse(datos.join("\n")) as Partial<CambioTiempoReal>;
      if (typeof cambio.recurso === "string" || cambio.recurso === null) {
        publicar({
          recurso: cambio.recurso,
          id: typeof cambio.id === "string" ? cambio.id : null,
          ...(typeof cambio.ts === "number" ? { ts: cambio.ts } : {}),
        });
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
}

async function leerFlujo(
  respuesta: Response,
  actual: number,
  signal: AbortSignal,
) {
  if (!respuesta.body) throw new Error("El servidor no inició el flujo de eventos.");
  const lector = respuesta.body.getReader();
  const decodificador = new TextDecoder();
  let pendiente = "";
  try {
    while (!signal.aborted && actual === generacion) {
      const lectura = await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Tiempo de espera del flujo SSE agotado.")), 65_000);
        lector.read().then(
          (resultado) => {
            clearTimeout(timer);
            resolve(resultado);
          },
          (error: unknown) => {
            clearTimeout(timer);
            reject(error);
          },
        );
      });
      if (lectura.done) return;
      pendiente += decodificador.decode(lectura.value, { stream: true });
      let separador = pendiente.indexOf("\n\n");
      while (separador >= 0) {
        publicarMarco(pendiente.slice(0, separador));
        pendiente = pendiente.slice(separador + 2);
        separador = pendiente.indexOf("\n\n");
      }
    }
  } finally {
    void lector.cancel().catch(() => {});
  }
}

async function conectar() {
  if (
    !desconexiones.size ||
    controlador ||
    reintento ||
    document.visibilityState === "hidden" ||
    rechazoNotificado
  ) return;
  const token = obtenerToken();
  if (!token) {
    sesionExpirada?.("Tu sesión ya no está disponible. Inicia sesión de nuevo.");
    return;
  }

  const actual = ++generacion;
  const abortador = new AbortController();
  controlador = abortador;
  try {
    const respuesta = await fetch(rutaEventos(), {
      method: "GET",
      headers: { Accept: "text/event-stream", Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: abortador.signal,
    });
    if (actual !== generacion) return;
    if (respuesta.status === 401) {
      rechazoNotificado = true;
      sesionExpirada?.("Tu sesión expiró o fue invalidada. Inicia sesión nuevamente.");
      return;
    }
    if (respuesta.status !== 200) {
      const retryAfter = Number(respuesta.headers.get("Retry-After"));
      throw Object.assign(new Error(`El flujo SSE respondió ${respuesta.status}.`), {
        retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
      });
    }
    await leerFlujo(respuesta, actual, abortador.signal);
  } catch (error) {
    if (!abortador.signal.aborted && actual === generacion) {
      const espera = (error as { retryAfter?: number }).retryAfter;
      programarReintento(espera);
    }
  } finally {
    if (controlador === abortador) controlador = null;
    if (actual === generacion && desconexiones.size && !reintento && !rechazoNotificado) {
      programarReintento();
    }
  }
}

function alCambiarVisibilidad() {
  if (document.visibilityState === "hidden") {
    if (reintento) clearTimeout(reintento);
    reintento = null;
    limpiarControlador();
  } else {
    void conectar();
  }
}

function alRecuperarRed() {
  if (reintento) clearTimeout(reintento);
  reintento = null;
  limpiarControlador();
  void conectar();
}

export function iniciarTiempoReal(alExpirar: SesionExpirada): () => void {
  const lease = () => {
    desconexiones.delete(lease);
    if (desconexiones.size) return;
    if (reintento) clearTimeout(reintento);
    reintento = null;
    limpiarControlador();
    sesionExpirada = null;
    rechazoNotificado = false;
    conexionEstablecida = false;
    if (manejadoresVisibilidad) {
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
      window.removeEventListener("online", alRecuperarRed);
      manejadoresVisibilidad = false;
    }
  };
  desconexiones.add(lease);
  sesionExpirada = alExpirar;
  rechazoNotificado = false;
  if (!manejadoresVisibilidad) {
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    window.addEventListener("online", alRecuperarRed);
    manejadoresVisibilidad = true;
  }
  void conectar();
  return lease;
}

export function escucharCambiosTiempoReal(oyente: Oyente): () => void {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}
