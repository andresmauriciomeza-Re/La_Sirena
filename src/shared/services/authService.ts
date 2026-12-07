import api from "./api";
import type {
  ApiErrorConEstado,
  ActivacionDatos,
  ActivacionResponse,
  LoginResponse,
  MensajeResponse,
  RegistroRequest,
  RegistroResponse,
  UsuarioApi,
} from "@/types/api";

const TOKEN_KEY = "sivpro.token.v1";
/** Marca que la sesión actual se abrió con Google (no con contraseña). Vive y
 *  muere junto al token: `borrarToken` la limpia al cerrar sesión. */
const SESION_GOOGLE_KEY = "sivpro.sesionGoogle.v1";

export function obtenerToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    // Almacenamiento bloqueado: se comporta como si no hubiera token.
    return null;
  }
}

export function guardarToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Sin cuota o almacenamiento deshabilitado: la sesión vive en memoria.
  }
}

export function borrarToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SESION_GOOGLE_KEY);
  } catch {
    // Almacenamiento bloqueado: no hay nada que borrar.
  }
}

/** Autentica contra el backend y deja el token guardado en localStorage. */
export async function login(
  correo: string,
  contrasena: string,
): Promise<{ token: string; usuario: UsuarioApi }> {
  const { data } = await api.post<LoginResponse>("/auth/login", {
    correo,
    contrasena,
  });
  if (!data?.token || !data?.usuario) {
    throw new Error("Respuesta de autenticación inválida. Intenta de nuevo.");
  }
  guardarToken(data.token);
  return { token: data.token, usuario: data.usuario };
}

/** Perfil completo del usuario autenticado (GET /auth/me): trae nombre,
 *  correo, teléfono, tipo y número de documento. Nunca la contraseña. */
export async function obtenerPerfil(): Promise<UsuarioApi> {
  const { data } = await api.get<UsuarioApi>("/auth/me");
  return data;
}

/** Guarda SOLO correo y teléfono en el backend (PUT /auth/perfil). */
export async function actualizarPerfil(datos: {
  correo: string;
  telefono: string;
}): Promise<UsuarioApi> {
  const { data } = await api.put<UsuarioApi>("/auth/perfil", datos);
  return data;
}

/** Elimina la cuenta en el backend (DELETE /usuarios/:id). El backend decide:
 *  sin registros asociados la borra de verdad; con ventas o contrataciones
 *  la desactiva en su lugar. `id` es el número de documento (el id real de
 *  la cuenta en tb_usuarios). */
export async function eliminarUsuario(
  id: string,
): Promise<{ accion: "eliminado" | "desactivado"; mensaje: string }> {
  const { data } = await api.delete<{
    accion: "eliminado" | "desactivado";
    mensaje: string;
  }>(`/usuarios/${encodeURIComponent(id)}`);
  return data;
}

export async function cambiarEstadoUsuario(
  id: string,
  estado: boolean,
): Promise<{ mensaje: string }> {
  const { data } = await api.patch<{ mensaje: string }>(
    `/usuarios/${encodeURIComponent(id)}/estado`,
    { estado },
  );
  return data;
}

export interface UsuarioListadoApi {
  id_usuario: string | number;
  tipo_documento: string | null;
  nombre: string;
  correo: string | null;
  telefono: string | null;
  estado: boolean;
  id_rol: string | number | null;
  rol: string;
  rol_estado: boolean | null;
  esCliente: boolean;
  esEmpleado: boolean;
  rolesExtra: string[];
  esSuperAdmin: boolean;
}

export interface ClienteListadoApi {
  id_cliente: string | number;
  id_usuario: string | number;
  cliente_estado: boolean;
  tipo_documento: string | null;
  nombre: string;
  correo: string | null;
  telefono: string | null;
  usuario_estado: boolean;
  id_rol: string | number;
  rol: string;
  rol_estado: boolean;
  cuenta_protegida?: boolean;
  /** Pedidos del cliente (tb_venta sin estado 'Anulado'); los cuenta el backend. */
  pedidos?: number | string | null;
}

export async function listarUsuarios(): Promise<UsuarioListadoApi[]> {
  const { data } = await api.get<UsuarioListadoApi[]>("/usuarios");
  return data;
}

export interface PermisoRolApi {
  id_permiso: number;
  modulo: string;
  nombre: string;
  descripcion: string | null;
  privilegios: { id_privilegio: number; nombre: string; descripcion: string | null }[];
}

export interface RolApi {
  id: string | number;
  nombre: string;
  descripcion: string;
  activo: boolean;
  usuariosAsignados: number;
  accesos: Record<string, string[]>;
}

export interface RolPayloadApi {
  nombre: string;
  descripcion: string;
  activo: boolean;
  accesos: Record<string, string[]>;
}

export async function listarPermisosRoles(): Promise<PermisoRolApi[]> {
  const { data } = await api.get<PermisoRolApi[]>("/permisos");
  return data;
}

export async function listarRoles(): Promise<RolApi[]> {
  const { data } = await api.get<RolApi[]>("/roles");
  return data;
}

export async function crearRol(datos: RolPayloadApi): Promise<RolApi> {
  const { data } = await api.post<RolApi>("/roles", datos);
  return data;
}

export async function editarRol(id: string, datos: RolPayloadApi): Promise<RolApi> {
  const { data } = await api.put<RolApi>(`/roles/${encodeURIComponent(id)}`, datos);
  return data;
}

export async function cambiarEstadoRol(id: string, estado: boolean): Promise<RolApi> {
  const { data } = await api.patch<RolApi>(`/roles/${encodeURIComponent(id)}/estado`, { estado });
  return data;
}

export async function eliminarRol(id: string): Promise<{ mensaje: string }> {
  const { data } = await api.delete<{ mensaje: string }>(`/roles/${encodeURIComponent(id)}`);
  return data;
}

export async function listarClientes(): Promise<ClienteListadoApi[]> {
  const { data } = await api.get<ClienteListadoApi[]>("/clientes");
  return data;
}

export async function crearCliente(datos: {
  tipoDocumento: string; numeroDocumento: string; nombre: string;
  correo: string; telefono: string; estado: boolean;
}): Promise<void> {
  await api.post('/clientes', datos);
}

export async function editarCliente(id: string, datos: {
  nombre: string; correo: string | null; telefono: string | null;
}): Promise<void> {
  await api.put(`/clientes/${encodeURIComponent(id)}`, datos);
}

export async function cambiarEstadoCliente(id: string, estado: boolean): Promise<void> {
  await api.patch(`/clientes/${encodeURIComponent(id)}/estado`, { estado });
}

export async function eliminarCliente(id: string): Promise<void> {
  await api.delete(`/clientes/${encodeURIComponent(id)}`);
}

export interface ClientePorDocumentoApi {
  documento: string | number;
  tipoDocumento: string;
  nombre: string;
  telefono: string | null;
  estado: boolean;
}

export interface ClientePorNombreApi {
  documento: string | number;
  tipoDocumento: string;
  nombre: string;
  estado: boolean;
}

export async function buscarClientePorDocumento(
  documento: string,
  _tipoDocumento?: string,
): Promise<ClientePorDocumentoApi> {
  const { data } = await api.get<ClientePorDocumentoApi>(
    `/clientes/documento/${encodeURIComponent(documento)}`,
  );
  return data;
}

export async function buscarClientesPorNombre(nombre: string): Promise<ClientePorNombreApi[]> {
  const { data } = await api.get<ClientePorNombreApi[]>("/clientes/buscar", {
    params: { q: nombre },
  });
  return data;
}

/** Pide un código de recuperación. El backend responde 200 exista o no el
 *  correo (para no revelar cuentas); 429 si llegan demasiadas solicitudes.
 *  No guarda token: la recuperación ocurre con el código, no con sesión. */
export async function solicitarCodigoRecuperacion(
  correo: string,
): Promise<MensajeResponse> {
  const { data } = await api.post<MensajeResponse>(
    "/auth/recuperar/solicitar",
    { correo },
  );
  return data;
}

/** Confirma que el código de 6 dígitos corresponde a ese correo y sigue vivo. */
export async function verificarCodigoRecuperacion(
  correo: string,
  codigo: string,
): Promise<{ valido: boolean }> {
  const { data } = await api.post<{ valido: boolean }>(
    "/auth/recuperar/verificar",
    { correo, codigo },
  );
  return data;
}

/** Aplica la contraseña nueva con el código ya verificado. */
export async function restablecerContrasena(
  correo: string,
  codigo: string,
  contrasena: string,
): Promise<MensajeResponse> {
  const { data } = await api.post<MensajeResponse>(
    "/auth/recuperar/restablecer",
    { correo, codigo, contrasena },
  );
  return data;
}

/** Crea la cuenta contra POST /auth/register. El endpoint no devuelve token,
 *  así que aquí no se guarda nada en localStorage ni se toca la sesión. */
export async function registrarCliente(
  datos: RegistroRequest,
): Promise<RegistroResponse> {
  const { data } = await api.post<RegistroResponse>("/auth/register", datos);
  return data;
}

// ── Activación de cuenta de empleado (rutas públicas, sin sesión) ─────────

/** Valida el enlace ?activar=<token> del correo de invitación y devuelve solo
 *  el nombre y el correo ENMASCARADO para el saludo del modal. Si el enlace
 *  venció o ya fue usado, el backend responde 400 con el mensaje que se pinta. */
export async function obtenerActivacion(
  token: string,
): Promise<ActivacionDatos> {
  const { data } = await api.get<ActivacionDatos>(
    `/auth/activacion/${encodeURIComponent(token)}`,
  );
  return data;
}

/** Guarda la contraseña creada por el empleado, invalida el enlace y devuelve
 *  el correo real para precargar el inicio de sesión. */
export async function activarCuenta(
  token: string,
  contrasena: string,
): Promise<ActivacionResponse> {
  const { data } = await api.post<ActivacionResponse>("/auth/activacion", {
    token,
    contrasena,
  });
  return data;
}

// ── Inicio de sesión con Google (Firebase Authentication) ─────────────────
// La sesión real sigue siendo el JWT de SIVPRO: Firebase solo se usa para
// obtener un ID token de Google y entregárselo al backend. El SDK se carga con
// import() dinámico al hacer clic, para que no entre en el bundle inicial.

/** Mensajes de la web para el flujo de Google (el backend manda `code`). */
export const MENSAJES_GOOGLE = {
  tokenInvalido: "No pudimos validar tu cuenta de Google. Inténtalo de nuevo.",
  noHabilitado:
    "Esta cuenta de Google no está vinculada a S.I.V.PRO. Inicia sesión con tu correo y contraseña, y vincúlala desde tu perfil.",
  reautenticar: "Por seguridad, vuelve a elegir tu cuenta de Google.",
  conflicto: "Esa cuenta de Google ya está vinculada a otro usuario.",
  demasiadosIntentos: "Demasiados intentos. Espera unos minutos.",
  noDisponible: "El inicio con Google no está disponible en este momento.",
  popupBloqueado:
    "Tu navegador bloqueó la ventana de Google. Permite ventanas emergentes e inténtalo de nuevo.",
} as const;

const CODIGOS_TOKEN_GOOGLE = new Set([
  "GOOGLE_TOKEN_INVALIDO",
  "GOOGLE_TOKEN_EXPIRADO",
  "GOOGLE_TOKEN_REVOCADO",
]);
const CODIGOS_GOOGLE_NO_DISPONIBLE = new Set([
  "GOOGLE_SIGN_IN_DESHABILITADO",
  "FIREBASE_NO_DISPONIBLE",
  "AUTENTICACION_NO_DISPONIBLE",
]);
/** El usuario cerró el popup: no es un error que mostrar. */
const CODIGOS_POPUP_CERRADO = new Set([
  "auth/popup-closed-by-user",
  "auth/cancelled-popup-request",
]);

/** Configuración de Firebase web, o null si el botón de Google debe ocultarse
 *  (variable de activación distinta de "true" o falta algún dato). */
function leerConfigFirebase() {
  const env = import.meta.env;
  if (env.VITE_GOOGLE_SIGN_IN_ENABLED !== "true") return null;
  const apiKey = env.VITE_FIREBASE_API_KEY;
  const authDomain = env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = env.VITE_FIREBASE_PROJECT_ID;
  const appId = env.VITE_FIREBASE_APP_ID;
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return { apiKey, authDomain, projectId, appId };
}

export const googleHabilitado = (): boolean => leerConfigFirebase() !== null;

/** ¿La sesión actual se abrió con Google? El backend no permite vincular así. */
export function sesionIniciadaConGoogle(): boolean {
  try {
    return localStorage.getItem(SESION_GOOGLE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Descarga el SDK mientras el usuario escribe su contraseña (Vincular), para
 *  que el popup se abra enseguida tras el clic y el navegador no lo bloquee. */
export function precargarGoogle(): void {
  if (!leerConfigFirebase()) return;
  void Promise.all([import("firebase/app"), import("firebase/auth")]).catch(() => undefined);
}

/** Abre el popup de Google y devuelve un ID token de Firebase recién emitido,
 *  o null si el usuario cerró la ventana. Nunca se guarda ni se reutiliza. */
export async function obtenerTokenGoogle(): Promise<string | null> {
  const config = leerConfigFirebase();
  if (!config) throw Object.assign(new Error(MENSAJES_GOOGLE.noDisponible), { code: "GOOGLE_SIGN_IN_DESHABILITADO" });
  const [{ initializeApp, getApps, getApp }, auth] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
  ]);
  const app = getApps().length ? getApp() : initializeApp(config);
  // Persistencia en memoria: la sesión de Firebase no sobrevive a la pestaña.
  let instancia;
  try {
    instancia = auth.initializeAuth(app, {
      persistence: auth.inMemoryPersistence,
      popupRedirectResolver: auth.browserPopupRedirectResolver,
    });
  } catch {
    // Ya se inicializó en un clic anterior: se reutiliza esa instancia.
    instancia = auth.getAuth(app);
  }
  const proveedor = new auth.GoogleAuthProvider();
  proveedor.setCustomParameters({ prompt: "select_account" });
  try {
    const { user } = await auth.signInWithPopup(instancia, proveedor);
    const idToken = await user.getIdToken();
    return idToken;
  } catch (err) {
    const codigo = (err as { code?: string }).code ?? "";
    if (CODIGOS_POPUP_CERRADO.has(codigo)) return null;
    throw err;
  } finally {
    // Firebase no guarda nada: el ID token ya se obtuvo (o falló).
    await auth.signOut(instancia).catch(() => undefined);
  }
}

/** Texto para mostrar ante un error del flujo de Google (de Firebase o del
 *  backend). Los demás errores conservan el mensaje que ya trae. */
export function mensajeErrorGoogle(err: unknown): string {
  const { code, status, message } = (err ?? {}) as ApiErrorConEstado;
  if (code === "auth/popup-blocked") return MENSAJES_GOOGLE.popupBloqueado;
  if (code === "auth/network-request-failed") return "No se pudo conectar con el servidor.";
  if (code === "ACCESO_GOOGLE_NO_HABILITADO") return MENSAJES_GOOGLE.noHabilitado;
  if (code === "GOOGLE_AUTENTICACION_REQUERIDA") return MENSAJES_GOOGLE.reautenticar;
  if (code === "GOOGLE_VINCULO_EN_CONFLICTO") return MENSAJES_GOOGLE.conflicto;
  if (code === "DEMASIADOS_INTENTOS" || status === 429) return MENSAJES_GOOGLE.demasiadosIntentos;
  if (code && CODIGOS_TOKEN_GOOGLE.has(code)) return MENSAJES_GOOGLE.tokenInvalido;
  if ((code && CODIGOS_GOOGLE_NO_DISPONIBLE.has(code)) || status === 503) return MENSAJES_GOOGLE.noDisponible;
  // Contraseña incorrecta (CONTRASENA_ACTUAL_INVALIDA): el backend manda el texto.
  if (message && (code || status)) return message;
  if (code?.startsWith("auth/")) return MENSAJES_GOOGLE.tokenInvalido;
  return message || MENSAJES_GOOGLE.tokenInvalido;
}

/** Login con Google: POST /auth/google con el ID token de Firebase. Responde
 *  igual que /auth/login, así que guarda el token y marca la sesión como Google.
 *  Devuelve null si el usuario cerró el popup. */
export async function loginConGoogle(): Promise<{ token: string; usuario: UsuarioApi } | null> {
  const idToken = await obtenerTokenGoogle();
  if (!idToken) return null;
  const { data } = await api.post<LoginResponse>("/auth/google", undefined, {
    headers: { Authorization: `Bearer ${idToken}` },
    sessionToken: idToken,
  });
  if (!data?.token || !data?.usuario) {
    throw new Error("Respuesta de autenticación inválida. Intenta de nuevo.");
  }
  guardarToken(data.token);
  try {
    localStorage.setItem(SESION_GOOGLE_KEY, "1");
  } catch {
    // Sin almacenamiento: la marca no se conserva y solo se ofrecería vincular.
  }
  return { token: data.token, usuario: data.usuario };
}

/** Vincula Google a la cuenta de la sesión. La contraseña se valida primero en
 *  la UI; el token de Firebase se pide AQUÍ, justo después, porque el backend
 *  solo acepta uno de menos de 5 minutos. Devuelve false si cerraron el popup. */
export async function vincularGoogle(contrasena: string): Promise<boolean> {
  const firebaseIdToken = await obtenerTokenGoogle();
  if (!firebaseIdToken) return false;
  await api.post(
    "/auth/google/vincular",
    { contrasena, firebaseIdToken },
    { checkoutAuth: true },
  );
  return true;
}

/** Desvincula Google (invalida las sesiones anteriores: quien llama cierra sesión). */
export async function desvincularGoogle(contrasena: string): Promise<void> {
  await api.post("/auth/google/desvincular", { contrasena }, { checkoutAuth: true });
}
