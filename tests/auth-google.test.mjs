import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { chromium } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Compila el servicio de autenticación con esbuild (mismo patrón que los otros
// tests). Firebase se reemplaza por un doble que anota cada llamada en
// `globalThis.__log`, y `fetch`/HTTP se simula con un adaptador de axios.
const requireVite = createRequire(import.meta.resolve("vite"));
const { build } = requireVite("esbuild");
const src = fileURLToPath(new URL("../src", import.meta.url));

const firebaseSimulado = {
  "firebase/app": `
    export const getApps = () => globalThis.__apps;
    export const getApp = () => globalThis.__apps[0];
    export const initializeApp = (config) => { globalThis.__log.push("initializeApp"); const app = { config }; globalThis.__apps.push(app); return app; };`,
  "firebase/auth": `
    export const inMemoryPersistence = { tipo: "memoria" };
    export const browserPopupRedirectResolver = {};
    export const initializeAuth = (app, opciones) => {
      globalThis.__log.push("initializeAuth");
      globalThis.__opciones = opciones;
      return { app };
    };
    export const getAuth = (app) => ({ app });
    export class GoogleAuthProvider {
      setCustomParameters(p) { globalThis.__parametros = p; }
    }
    export const signInWithPopup = async () => {
      globalThis.__log.push("popup");
      if (globalThis.__popupError) throw Object.assign(new Error("firebase"), { code: globalThis.__popupError });
      return { user: { email: globalThis.__correo, getIdToken: async () => { globalThis.__log.push("getIdToken"); return "firebase-token-" + (++globalThis.__n); } } };
    };
    export const signOut = async () => { globalThis.__log.push("signOut"); };`,
};

const simularFirebase = {
  name: "firebase-simulado",
  setup(b) {
    b.onResolve({ filter: /^firebase\// }, (a) => ({ path: a.path, namespace: "fb" }));
    b.onLoad({ filter: /.*/, namespace: "fb" }, (a) => ({ contents: firebaseSimulado[a.path], loader: "js" }));
  },
};

const compilado = await build({
  stdin: {
    contents: `export * from "@/shared/services/authService"; export { default as api } from "@/shared/services/api";`,
    resolveDir: src,
  },
  alias: { "@": src },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  packages: "external",
  define: { "import.meta.env": "globalThis.__ENV" },
  plugins: [simularFirebase],
});

const memoria = new Map();
globalThis.localStorage = {
  getItem: (k) => (memoria.has(k) ? memoria.get(k) : null),
  setItem: (k, v) => void memoria.set(k, String(v)),
  removeItem: (k) => void memoria.delete(k),
};
const ENV_COMPLETO = {
  VITE_GOOGLE_SIGN_IN_ENABLED: "true",
  VITE_FIREBASE_API_KEY: "k",
  VITE_FIREBASE_AUTH_DOMAIN: "d.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: "p",
  VITE_FIREBASE_APP_ID: "a",
  VITE_API_URL: "http://backend.test/api",
};
globalThis.__ENV = { ...ENV_COMPLETO };

const temporal = fileURLToPath(new URL("./.auth-google-compilado.mjs", import.meta.url));
writeFileSync(temporal, compilado.outputFiles[0].text);
const auth = await import(pathToFileURL(temporal));
rmSync(temporal);
const { api, googleHabilitado, MENSAJES_GOOGLE, mensajeErrorGoogle, obtenerTokenGoogle, loginConGoogle, vincularGoogle, desvincularGoogle, sesionIniciadaConGoogle, borrarToken, guardarToken, registrarConGoogle, olvidarRegistroGoogle, correoRegistroGoogle } = auth;

// Fetch simulado: anota "fetch ..." en el mismo registro que Firebase para
// comprobar el ORDEN de las llamadas. `respuesta` decide qué contesta el backend.
let respuesta = () => ({ status: 204, data: undefined });
const peticiones = [];
api.defaults.adapter = async (config) => {
  const peticion = {
    url: config.url,
    authorization: config.headers.Authorization,
    body: config.data ? JSON.parse(config.data) : undefined,
  };
  peticiones.push(peticion);
  globalThis.__log.push(`fetch ${config.url}`);
  const { status, data } = respuesta(peticion);
  if (status >= 400) {
    throw Object.assign(new Error(`HTTP ${status}`), { config, response: { status, data, headers: {}, config } });
  }
  return { status, data, headers: {}, config, statusText: "" };
};

const reiniciar = () => {
  globalThis.__log = [];
  globalThis.__apps = [];
  globalThis.__n = 0;
  globalThis.__popupError = undefined;
  globalThis.__correo = "ana@gmail.com";
  olvidarRegistroGoogle();
  globalThis.__ENV = { ...ENV_COMPLETO };
  peticiones.length = 0;
  respuesta = () => ({ status: 204, data: undefined });
  memoria.clear();
};
const errorApi = (status, code) => (peticion) => ({ status, data: { error: { message: "Mensaje del servidor", code } } });
const fallo = async (promesa) => {
  try { await promesa; } catch (e) { return e; }
  assert.fail("debía fallar");
};

test("cada código de error del backend da su mensaje", () => {
  const casos = [
    [{ status: 401, code: "GOOGLE_TOKEN_INVALIDO" }, MENSAJES_GOOGLE.tokenInvalido],
    [{ status: 401, code: "GOOGLE_TOKEN_EXPIRADO" }, MENSAJES_GOOGLE.tokenInvalido],
    [{ status: 401, code: "GOOGLE_TOKEN_REVOCADO" }, MENSAJES_GOOGLE.tokenInvalido],
    [{ status: 403, code: "ACCESO_GOOGLE_NO_HABILITADO" }, MENSAJES_GOOGLE.noHabilitado],
    [{ status: 403, code: "GOOGLE_AUTENTICACION_REQUERIDA" }, MENSAJES_GOOGLE.reautenticar],
    [{ status: 409, code: "GOOGLE_VINCULO_EN_CONFLICTO" }, MENSAJES_GOOGLE.conflicto],
    [{ status: 429, code: "DEMASIADOS_INTENTOS" }, MENSAJES_GOOGLE.demasiadosIntentos],
    [{ status: 503, code: "GOOGLE_SIGN_IN_DESHABILITADO" }, MENSAJES_GOOGLE.noDisponible],
    [{ status: 503, code: "FIREBASE_NO_DISPONIBLE" }, MENSAJES_GOOGLE.noDisponible],
    [{ status: 503, code: "AUTENTICACION_NO_DISPONIBLE" }, MENSAJES_GOOGLE.noDisponible],
    [{ code: "auth/popup-blocked" }, MENSAJES_GOOGLE.popupBloqueado],
  ];
  for (const [error, esperado] of casos) {
    assert.equal(mensajeErrorGoogle(Object.assign(new Error("x"), error)), esperado, JSON.stringify(error));
  }
  assert.equal(MENSAJES_GOOGLE.noHabilitado, "Esta cuenta de Google no está vinculada a S.I.V.PRO. Inicia sesión con tu correo y contraseña, y vincúlala desde tu perfil.");
  assert.equal(MENSAJES_GOOGLE.popupBloqueado, "Tu navegador bloqueó la ventana de Google. Permite ventanas emergentes e inténtalo de nuevo.");
  // Contraseña incorrecta: se muestra el texto que manda el backend.
  const clave = Object.assign(new Error("La contraseña actual es incorrecta."), { status: 403, code: "CONTRASENA_ACTUAL_INVALIDA" });
  assert.equal(mensajeErrorGoogle(clave), "La contraseña actual es incorrecta.");
});

test("los errores llegan mapeados desde una respuesta HTTP real simulada", async () => {
  reiniciar();
  const porCodigo = {
    GOOGLE_TOKEN_EXPIRADO: [401, MENSAJES_GOOGLE.tokenInvalido],
    ACCESO_GOOGLE_NO_HABILITADO: [403, MENSAJES_GOOGLE.noHabilitado],
    DEMASIADOS_INTENTOS: [429, MENSAJES_GOOGLE.demasiadosIntentos],
    FIREBASE_NO_DISPONIBLE: [503, MENSAJES_GOOGLE.noDisponible],
  };
  for (const [code, [status, esperado]] of Object.entries(porCodigo)) {
    reiniciar();
    respuesta = errorApi(status, code);
    const e = await fallo(loginConGoogle());
    assert.equal(mensajeErrorGoogle(e), esperado, code);
    assert.equal(sesionIniciadaConGoogle(), false);
  }
});

test("el botón no se muestra si falta una variable o el interruptor no es \"true\"", () => {
  reiniciar();
  assert.equal(googleHabilitado(), true);
  for (const variable of ["VITE_FIREBASE_API_KEY", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID", "VITE_FIREBASE_APP_ID"]) {
    globalThis.__ENV = { ...ENV_COMPLETO, [variable]: "" };
    assert.equal(googleHabilitado(), false, variable);
    const sinVariable = { ...ENV_COMPLETO };
    delete sinVariable[variable];
    globalThis.__ENV = sinVariable;
    assert.equal(googleHabilitado(), false, variable);
  }
  for (const valor of [undefined, "false", "TRUE", "1", ""]) {
    globalThis.__ENV = { ...ENV_COMPLETO, VITE_GOOGLE_SIGN_IN_ENABLED: valor };
    assert.equal(googleHabilitado(), false, String(valor));
  }
  // Y la pantalla de login solo pinta el botón cuando está habilitado.
  const login = readFileSync(new URL("../src/features/auth/pages/LoginScreen.tsx", import.meta.url), "utf8");
  assert.match(login, /const mostrarGoogle = googleHabilitado\(\)/);
  assert.match(login, /\{mostrarGoogle && \(/);
});

test("sin configuración no se abre Firebase ni se llama al backend", async () => {
  reiniciar();
  globalThis.__ENV = { ...ENV_COMPLETO, VITE_GOOGLE_SIGN_IN_ENABLED: "false" };
  const e = await fallo(loginConGoogle());
  assert.equal(mensajeErrorGoogle(e), MENSAJES_GOOGLE.noDisponible);
  assert.deepEqual(globalThis.__log, []);
});

test("login: persistencia en memoria, select_account, signOut tras el token y Bearer de Firebase", async () => {
  reiniciar();
  respuesta = () => ({ status: 200, data: { token: "jwt-sivpro", usuario: { id: 1, nombre: "Ana", correo: "a@x.co", googleVinculado: true } } });
  const resultado = await loginConGoogle();
  assert.equal(resultado.token, "jwt-sivpro");
  assert.deepEqual(globalThis.__log, ["initializeApp", "initializeAuth", "popup", "getIdToken", "signOut", "fetch /auth/google"]);
  assert.equal(globalThis.__opciones.persistence.tipo, "memoria");
  assert.deepEqual(globalThis.__parametros, { prompt: "select_account" });
  assert.equal(peticiones[0].authorization, "Bearer firebase-token-1");
  assert.equal(peticiones[0].body, undefined);
  assert.equal(memoria.get("sivpro.token.v1"), "jwt-sivpro");
  assert.equal(sesionIniciadaConGoogle(), true);
  borrarToken();
  assert.equal(sesionIniciadaConGoogle(), false);
});

test("cerrar el popup no es un error ni llama al backend", async () => {
  for (const codigo of ["auth/popup-closed-by-user", "auth/cancelled-popup-request"]) {
    reiniciar();
    globalThis.__popupError = codigo;
    assert.equal(await loginConGoogle(), null);
    assert.equal(await obtenerTokenGoogle(), null);
    assert.equal(peticiones.length, 0);
    assert.ok(globalThis.__log.includes("signOut"));
  }
  reiniciar();
  guardarToken("jwt-sesion");
  globalThis.__popupError = "auth/popup-closed-by-user";
  assert.equal(await vincularGoogle("Clave123"), false);
  assert.equal(peticiones.length, 0);
});

test("popup bloqueado se traduce al mensaje del navegador", async () => {
  reiniciar();
  globalThis.__popupError = "auth/popup-blocked";
  const e = await fallo(loginConGoogle());
  assert.equal(mensajeErrorGoogle(e), MENSAJES_GOOGLE.popupBloqueado);
  assert.equal(peticiones.length, 0);
});

test("vincular pide el token DESPUÉS del popup, nunca antes ni guardado", async () => {
  reiniciar();
  guardarToken("jwt-sesion");
  assert.equal(await vincularGoogle("Clave123"), true);
  // Ninguna petición ni token antes del popup: el orden lo demuestra.
  assert.deepEqual(globalThis.__log, ["initializeApp", "initializeAuth", "popup", "getIdToken", "signOut", "fetch /auth/google/vincular"]);
  assert.equal(peticiones[0].authorization, "Bearer jwt-sesion");
  assert.deepEqual(peticiones[0].body, { contrasena: "Clave123", firebaseIdToken: "firebase-token-1" });
  // Un segundo intento obtiene un token nuevo, no reutiliza el anterior.
  globalThis.__log.length = 0;
  assert.equal(await vincularGoogle("Clave123"), true);
  assert.equal(peticiones[1].body.firebaseIdToken, "firebase-token-2");
  assert.ok(globalThis.__log.indexOf("getIdToken") < globalThis.__log.indexOf("fetch /auth/google/vincular"));
});

test("vincular: errores del backend y contraseña incorrecta no cierran la sesión", async () => {
  reiniciar();
  guardarToken("jwt-sesion");
  respuesta = () => ({ status: 403, data: { error: { message: "La contraseña actual es incorrecta.", code: "CONTRASENA_ACTUAL_INVALIDA" } } });
  assert.equal(mensajeErrorGoogle(await fallo(vincularGoogle("mala"))), "La contraseña actual es incorrecta.");
  respuesta = errorApi(409, "GOOGLE_VINCULO_EN_CONFLICTO");
  assert.equal(mensajeErrorGoogle(await fallo(vincularGoogle("Clave123"))), MENSAJES_GOOGLE.conflicto);
  respuesta = errorApi(401, "GOOGLE_TOKEN_EXPIRADO");
  assert.equal(mensajeErrorGoogle(await fallo(vincularGoogle("Clave123"))), MENSAJES_GOOGLE.tokenInvalido);
  assert.equal(memoria.get("sivpro.token.v1"), "jwt-sesion");
});

test("desvincular envía solo la contraseña y no abre Firebase", async () => {
  reiniciar();
  guardarToken("jwt-sesion");
  await desvincularGoogle("Clave123");
  assert.deepEqual(globalThis.__log, ["fetch /auth/google/desvincular"]);
  assert.equal(peticiones[0].authorization, "Bearer jwt-sesion");
  assert.deepEqual(peticiones[0].body, { contrasena: "Clave123" });
});

test("Firebase solo se carga con import() dinámico (no entra al bundle inicial)", () => {
  const revisar = (dir) => {
    for (const nombre of readdirSync(dir)) {
      const ruta = join(dir, nombre);
      if (statSync(ruta).isDirectory()) { revisar(ruta); continue; }
      if (!/\.(ts|tsx)$/.test(nombre)) continue;
      const texto = readFileSync(ruta, "utf8");
      assert.doesNotMatch(texto, /^\s*import\s[^"'\n]*from\s+["']firebase\//m, ruta);
      assert.doesNotMatch(texto, /^\s*import\s+["']firebase\//m, ruta);
    }
  };
  revisar(src);
});

// ── Registro con Google (servicio) ────────────────────────────────────────

const CORREO = "ana@gmail.com";
const DATOS = { tipoDocumento: "CC", numeroDocumento: "1234567890", nombre: "Ana Ruiz", telefono: "3001234567", contrasena: "ClaveSegura1", aceptaTerminos: true };
const SESION = { token: "jwt-nuevo", usuario: { id: "1234567890", nombre: "Ana Ruiz", correo: CORREO, rol: "Cliente", googleVinculado: true, roles: [{ id: 2, nombre: "Cliente", permisos: [] }] } };
const rechazo = (code) => ({ status: 403, data: { error: { message: "x", code } } });
const sinCuenta = rechazo("GOOGLE_CUENTA_NO_REGISTRADA");
const sinAcceso = rechazo("ACCESO_GOOGLE_NO_HABILITADO");
const popups = () => globalThis.__log.filter((l) => l === "popup").length;
const rutas = () => peticiones.map((p) => p.url);

/** Login rechazado: deja el correo y el token en memoria. */
async function llegarAlRegistro() {
  reiniciar();
  respuesta = () => sinCuenta;
  const error = await fallo(loginConGoogle());
  assert.equal(error.correoRegistro, CORREO);
  peticiones.length = 0;
}

test("registro: body con los nombres exactos, sin correo, y reutiliza el token reciente", async () => {
  await llegarAlRegistro();
  assert.equal(correoRegistroGoogle(), CORREO);
  assert.equal(memoria.size, 0, "el token de Firebase no se guarda en localStorage");
  respuesta = () => ({ status: 201, data: SESION });
  assert.deepEqual(await registrarConGoogle(CORREO, DATOS), SESION);
  assert.equal(popups(), 1);
  assert.deepEqual(rutas(), ["/auth/google/registro"]);
  assert.equal(peticiones[0].authorization, "Bearer firebase-token-1");
  assert.deepEqual(Object.keys(peticiones[0].body).sort(), ["aceptaTerminos", "contrasena", "nombre", "numeroDocumento", "telefono", "tipoDocumento"]);
  assert.equal(memoria.get("sivpro.token.v1"), "jwt-nuevo");
  assert.equal(sesionIniciadaConGoogle(), true);
  assert.equal(correoRegistroGoogle(), null, "tras el éxito se borra la memoria");
});

test("registro: a los 50 minutos se reabre Google con login_hint", async (t) => {
  await llegarAlRegistro();
  const inicio = Date.now();
  const reloj = t.mock.method(Date, "now", () => inicio + 49 * 60_000);
  respuesta = () => ({ status: 409, data: { error: { message: "x", code: "DOCUMENTO_DUPLICADO" } } });
  await fallo(registrarConGoogle(CORREO, DATOS));
  assert.equal(popups(), 1);
  reloj.mock.mockImplementation(() => inicio + 51 * 60_000);
  respuesta = () => ({ status: 201, data: SESION });
  await registrarConGoogle(CORREO, DATOS);
  assert.equal(popups(), 2);
  assert.deepEqual(globalThis.__parametros, { prompt: "select_account", login_hint: CORREO });
  assert.equal(peticiones.at(-1).authorization, "Bearer firebase-token-2");
});

test("registro: sin token se reabre Google; otra cuenta o popup cerrado no registran", async () => {
  reiniciar();
  globalThis.__correo = "otra@gmail.com";
  const error = await fallo(registrarConGoogle(CORREO, DATOS));
  assert.equal(mensajeErrorGoogle(error), "Elegiste otra cuenta de Google. Usa la misma cuenta o cambia el correo del formulario.");
  assert.equal(peticiones.length, 0);
  globalThis.__popupError = "auth/popup-closed-by-user";
  assert.equal(await registrarConGoogle(CORREO, DATOS), null);
  assert.equal(peticiones.length, 0);
});

test("registro: cada 409, 400 y token rechazado", async () => {
  await llegarAlRegistro();
  for (const [code, esperado] of [
    ["CORREO_DUPLICADO", "Ese correo ya tiene una cuenta. Inicia sesión con tu contraseña y vincula Google desde Mi perfil."],
    ["DOCUMENTO_DUPLICADO", "Ese documento ya está registrado."],
    ["GOOGLE_VINCULO_EN_CONFLICTO", "Esa cuenta de Google ya está vinculada a otro usuario."],
  ]) {
    respuesta = errorApi(409, code);
    assert.equal(mensajeErrorGoogle(await fallo(registrarConGoogle(CORREO, DATOS))), esperado, code);
  }
  respuesta = errorApi(400, undefined);
  assert.equal(mensajeErrorGoogle(await fallo(registrarConGoogle(CORREO, DATOS))), "Mensaje del servidor");
  assert.equal(popups(), 1);
  respuesta = errorApi(401, "GOOGLE_TOKEN_EXPIRADO");
  assert.equal(mensajeErrorGoogle(await fallo(registrarConGoogle(CORREO, DATOS))), MENSAJES_GOOGLE.tokenInvalido);
  await fallo(registrarConGoogle(CORREO, DATOS));
  assert.equal(popups(), 2, "un token rechazado no se reutiliza");
});

test("registro: AUTENTICACION_NO_DISPONIBLE intenta /auth/google una vez y no repite el registro", async () => {
  const noDisponible = { status: 503, data: { error: { message: "x", code: "AUTENTICACION_NO_DISPONIBLE" } } };
  await llegarAlRegistro();
  respuesta = (p) => (p.url === "/auth/google" ? { status: 200, data: SESION } : noDisponible);
  assert.deepEqual(await registrarConGoogle(CORREO, DATOS), SESION);
  assert.deepEqual(rutas(), ["/auth/google/registro", "/auth/google"]);
  assert.deepEqual(peticiones.map((p) => p.authorization), ["Bearer firebase-token-1", "Bearer firebase-token-1"]);
  assert.equal(sesionIniciadaConGoogle(), true);

  for (const ingreso of [sinAcceso, noDisponible]) {
    await llegarAlRegistro();
    respuesta = (p) => (p.url === "/auth/google" ? ingreso : noDisponible);
    assert.equal(mensajeErrorGoogle(await fallo(registrarConGoogle(CORREO, DATOS))), MENSAJES_GOOGLE.noDisponible);
    assert.deepEqual(rutas(), ["/auth/google/registro", "/auth/google"]);
    assert.equal(memoria.size, 0);
  }
});

const OTROS_RECHAZOS = [
  ["GOOGLE_CUENTA_SIN_VINCULAR", "Ya tienes una cuenta con este correo. Inicia sesión con tu contraseña y luego vincula Google desde Mi perfil."],
  ["CUENTA_PENDIENTE_ACTIVACION", "Tu cuenta aún no está activada. Revisa tu correo para activarla."],
  ["ACCESO_GOOGLE_NO_HABILITADO", "Esta cuenta de Google no está vinculada a S.I.V.PRO. Inicia sesión con tu correo y contraseña, y vincúlala desde tu perfil."],
];

test("login: solo GOOGLE_CUENTA_NO_REGISTRADA guarda el token para registrarse", async () => {
  for (const [code, esperado] of OTROS_RECHAZOS) {
    await llegarAlRegistro();
    respuesta = () => rechazo(code);
    const error = await fallo(loginConGoogle());
    assert.equal(mensajeErrorGoogle(error), esperado, code);
    assert.equal(error.correoRegistro, undefined, code);
    assert.equal(error.correoCuenta, code === "GOOGLE_CUENTA_SIN_VINCULAR" ? CORREO : undefined, code);
    assert.equal(correoRegistroGoogle(), null, "no queda nada en memoria");
  }
});

test("los textos nuevos y los errores de Google tienen traducción al inglés", () => {
  const i18n = readFileSync(new URL("../src/shared/i18n/auth.ts", import.meta.url), "utf8");
  for (const frase of Object.values(MENSAJES_GOOGLE)) assert.ok(i18n.includes(`"${frase}"`), frase);
  const perfil = readFileSync(new URL("../src/features/customers/pages/CustomerProfileScreen.tsx", import.meta.url), "utf8");
  for (const [, clave] of perfil.matchAll(/"(auth\.perfilGoogle\.\w+)"/g)) {
    assert.equal(i18n.split(`"${clave}"`).length, 3, clave);
  }
  for (const clave of ["aviso", "avisoSinGoogle", "iniciaConContrasena", "vinculaDesdePerfil", "crearCuenta"]) {
    assert.equal(i18n.split(`"auth.google.${clave}"`).length, 3, clave);
  }
});

// ── Pantallas: la app real en Chromium, con Firebase y API simulados ──────
// Sin Vite ni servidor: Playwright responde las peticiones de un origen ficticio.

test("pantallas del registro con Google", async (t) => {
  const paquete = await build({
    stdin: {
      contents: `import { createRoot } from "react-dom/client"; import App from "./App"; import { IdiomaProvider } from "./shared/i18n";
        createRoot(document.getElementById("root")).render(<IdiomaProvider><App /></IdiomaProvider>);`,
      resolveDir: src,
      loader: "tsx",
    },
    alias: { "@": src },
    bundle: true,
    write: false,
    outdir: "salida",
    format: "iife",
    jsx: "automatic",
    logLevel: "silent",
    define: { "import.meta.env": "globalThis.__ENV", "import.meta.glob": "globalThis.__glob", "process.env.NODE_ENV": '"production"' },
    loader: { ".png": "dataurl", ".jpg": "dataurl", ".jpeg": "dataurl", ".webp": "dataurl", ".svg": "dataurl", ".woff2": "empty", ".woff": "empty", ".css": "empty" },
    plugins: [simularFirebase],
  });
  const js = paquete.outputFiles.find((f) => f.path.endsWith(".js")).text;
  const navegador = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  t.after(() => navegador.close());

  const ORIGEN = "http://sivpro.test";
  async function abrir(st, ruta, responder = () => undefined) {
    const contexto = await navegador.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: "block", reducedMotion: "reduce" });
    st.after(() => contexto.close());
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(10_000);
    await pagina.clock.install();
    const llamadas = [];
    const errores = [];
    pagina.on("pageerror", (e) => errores.push(e.message));
    st.after(() => assert.deepEqual(errores, []));
    await pagina.addInitScript((env) => {
      Object.assign(globalThis, { __ENV: env, __log: [], __apps: [], __n: 0, __correo: "ana@gmail.com", __glob: () => ({}) });
    }, { ...ENV_COMPLETO, VITE_API_URL: "/api" });
    await pagina.route("**/*", async (route) => {
      const peticion = route.request();
      const url = new URL(peticion.url());
      if (url.origin !== ORIGEN) return route.abort();
      if (url.pathname === "/app.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: js });
      if (!url.pathname.startsWith("/api/")) {
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<!doctype html><meta charset="utf-8"><style>[aria-hidden="true"]{pointer-events:none}</style><div id="root"></div><script src="/app.js"></script>' });
      }
      const llamada = { ruta: url.pathname.slice(4), metodo: peticion.method(), authorization: peticion.headers().authorization, body: peticion.postDataJSON() };
      llamadas.push(llamada);
      const { status = 200, data = [] } = responder(llamada) ?? {};
      return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
    });
    await pagina.goto(ORIGEN + ruta);
    const auth = () => llamadas.filter((l) => l.metodo === "POST" && l.ruta.startsWith("/auth/"));
    return { pagina, llamadas, auth };
  }

  const campo = (pagina, nombre) => pagina.getByLabel(nombre, { exact: true });
  const boton = (pagina, nombre) => pagina.getByRole("button", { name: nombre, exact: true });
  const AVISO = "Estás creando tu cuenta con Google (ana@gmail.com). Completa tus datos para terminar.";

  async function llenar(pagina) {
    await campo(pagina, "Número de documento").fill("1234567890");
    await campo(pagina, "Nombre completo").fill("Ana Ruiz");
    await campo(pagina, "Teléfono").fill("3001234567");
    await campo(pagina, "Contraseña").fill("ClaveSegura1");
    await campo(pagina, "Confirmar contraseña").fill("ClaveSegura1");
    await pagina.getByRole("checkbox").check();
  }

  async function entrarEnModoGoogle(st, registro) {
    const sesion = await abrir(st, "/login", (l) => {
      if (l.ruta === "/auth/google") return sinCuenta;
      if (l.ruta === "/auth/google/registro") return registro?.(l);
      if (l.ruta === "/auth/me") return { data: SESION.usuario };
    });
    await boton(sesion.pagina, "Continuar con Google").click();
    await sesion.pagina.getByText(AVISO).waitFor();
    return sesion;
  }

  await t.test("una cuenta no registrada lleva al registro con el estado y el 201 inicia sesión", async (st) => {
    const { pagina, auth } = await entrarEnModoGoogle(st, () => ({ status: 201, data: SESION }));
    assert.equal(pagina.url(), ORIGEN + "/register");
    assert.deepEqual(await pagina.evaluate(() => history.state.usr), { registroGoogle: { correo: CORREO } });
    const almacenado = () => pagina.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state]));
    assert.doesNotMatch(await almacenado(), /firebase-token/);
    const correo = campo(pagina, "Correo electrónico");
    assert.equal(await correo.inputValue(), CORREO);
    assert.equal(await correo.getAttribute("readonly"), null);
    assert.deepEqual(await pagina.locator("select option").evaluateAll((o) => o.map((e) => e.value)), ["CC", "CE", "PP"]);

    await llenar(pagina);
    await boton(pagina, "Crear cuenta con Google").click();
    await pagina.getByText("¡Bienvenida, Ana!").waitFor();
    await pagina.waitForURL(ORIGEN + "/");
    const registros = auth().filter((l) => l.ruta === "/auth/google/registro");
    assert.equal(registros.length, 1);
    assert.deepEqual(registros[0].body, DATOS);
    assert.equal(registros[0].authorization, "Bearer firebase-token-1");
    assert.equal(await pagina.evaluate(() => localStorage.getItem("sivpro.sesionGoogle.v1")), "1");
    assert.doesNotMatch(await almacenado(), /firebase-token/);

    await pagina.goto(ORIGEN + "/profile");
    await pagina.getByText("Vinculada. Puedes entrar con el botón «Continuar con Google».").waitFor();
  });

  await t.test("los 409 muestran su aviso, con enlace al login o bajo el documento", async (st) => {
    let code = "DOCUMENTO_DUPLICADO";
    const { pagina } = await entrarEnModoGoogle(st, () => ({ status: 409, data: { error: { message: "x", code } } }));
    await llenar(pagina);
    const enviar = boton(pagina, "Crear cuenta con Google");
    await enviar.click();
    await pagina.getByRole("alert").filter({ hasText: "Ese documento ya está registrado." }).waitFor();
    assert.equal(await pagina.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Número de documento");
    code = "GOOGLE_VINCULO_EN_CONFLICTO";
    await enviar.click();
    await pagina.getByRole("alert").filter({ hasText: "Esa cuenta de Google ya está vinculada a otro usuario." }).waitFor();
    code = "CORREO_DUPLICADO";
    await enviar.click();
    await pagina.getByRole("alert").filter({ hasText: "Ese correo ya tiene una cuenta." }).waitFor();
    await boton(pagina, "Ir a iniciar sesión").click();
    await pagina.waitForURL(ORIGEN + "/login");
  });

  await t.test("los demás rechazos se quedan en el login con su mensaje", async (st) => {
    for (const [code, mensaje] of OTROS_RECHAZOS) {
      const { pagina, auth } = await abrir(st, "/login", (l) => (l.ruta === "/auth/google" ? rechazo(code) : undefined));
      await boton(pagina, "Continuar con Google").click();
      await pagina.getByRole("alert").filter({ hasText: mensaje }).waitFor();
      assert.equal(pagina.url(), ORIGEN + "/login", code);
      assert.equal(await campo(pagina, "Correo electrónico").inputValue(), code === "GOOGLE_CUENTA_SIN_VINCULAR" ? CORREO : "", code);
      assert.deepEqual(auth().map((l) => l.ruta), ["/auth/google"]);
    }
  });

  const SIN_GOOGLE = "Con este correo tu cuenta se creará sin Google y deberás confirmarla desde tu correo. Podrás vincular Google después desde Mi perfil.";

  await t.test("otro correo pasa al registro normal y el de Google devuelve el modo, sin borrar datos", async (st) => {
    const { pagina, auth } = await entrarEnModoGoogle(st, () => ({ status: 409, data: { error: { message: "x", code: "CORREO_DUPLICADO" } } }));
    await llenar(pagina);
    const correo = campo(pagina, "Correo electrónico");
    await boton(pagina, "Crear cuenta con Google").click();
    await pagina.getByRole("alert").filter({ hasText: "Ese correo ya tiene una cuenta." }).waitFor();

    await correo.fill("otro@correo.com");
    await pagina.getByText(SIN_GOOGLE).waitFor();
    await boton(pagina, "Crear cuenta").waitFor();
    assert.equal(await boton(pagina, "Crear cuenta con Google").count(), 0);
    assert.equal(await pagina.getByText(AVISO).count(), 0);
    assert.equal(await pagina.getByRole("alert").count(), 0, "el aviso del envío anterior se quita");
    assert.equal(await boton(pagina, "Usar otro correo").count(), 0);
    assert.equal(await campo(pagina, "Número de documento").inputValue(), DATOS.numeroDocumento);
    assert.equal(await campo(pagina, "Contraseña").inputValue(), DATOS.contrasena);
    assert.equal(await pagina.getByRole("checkbox").isChecked(), true);

    await correo.fill("  ANA@Gmail.com ");
    await pagina.getByText(AVISO).waitFor();
    assert.equal(await pagina.getByText(SIN_GOOGLE).count(), 0);
    await boton(pagina, "Crear cuenta con Google").click();
    await pagina.getByRole("alert").filter({ hasText: "Ese correo ya tiene una cuenta." }).waitFor();
    const registros = auth().filter((l) => l.ruta !== "/auth/google");
    assert.deepEqual(registros.map((l) => [l.ruta, l.body]), [["/auth/google/registro", DATOS], ["/auth/google/registro", DATOS]]);
  });

  await t.test("con otro correo usa el registro normal, con sus validaciones", async (st) => {
    const { pagina, llamadas, auth } = await entrarEnModoGoogle(st);
    llamadas.length = 0;
    await llenar(pagina);
    await campo(pagina, "Correo electrónico").fill("otro@correo");
    await boton(pagina, "Crear cuenta").click();
    await pagina.locator("#email-error").waitFor();
    assert.equal(auth().length, 0);
    await campo(pagina, "Correo electrónico").fill("otro@correo.com");
    await boton(pagina, "Crear cuenta").click();
    await pagina.waitForURL(ORIGEN + "/login");
    const { aceptaTerminos, ...campos } = DATOS;
    assert.deepEqual(auth().map((l) => [l.ruta, l.body, l.authorization]), [["/auth/register", { ...campos, correo: "otro@correo.com" }, undefined]]);
  });

  await t.test("token vencido: otra cuenta en el popup bloquea el registro", async (st) => {
    const { pagina, auth } = await entrarEnModoGoogle(st);
    await llenar(pagina);
    await pagina.clock.fastForward("51:00");
    await pagina.evaluate(() => { globalThis.__correo = "otra@gmail.com"; });
    await boton(pagina, "Crear cuenta con Google").click();
    await pagina.getByRole("alert").filter({ hasText: "Elegiste otra cuenta de Google." }).waitFor();
    assert.deepEqual(await pagina.evaluate(() => globalThis.__parametros), { prompt: "select_account", login_hint: CORREO });
    assert.deepEqual(auth().map((l) => l.ruta), ["/auth/google"]);
  });

  await t.test("sin estado (o tras recargar) el registro es el de siempre", async (st) => {
    const recargado = await entrarEnModoGoogle(st);
    await recargado.pagina.reload();
    await boton(recargado.pagina, "Crear cuenta").waitFor();
    assert.equal(await recargado.pagina.getByText(AVISO).count(), 0);

    const { pagina, auth } = await abrir(st, "/register", (l) =>
      (l.ruta === "/auth/register" ? { status: 201, data: { usuario: SESION.usuario, correoEnviado: true } } : undefined));
    await llenar(pagina);
    await campo(pagina, "Correo electrónico").fill(CORREO);
    await boton(pagina, "Crear cuenta").click();
    await pagina.waitForURL(ORIGEN + "/login");
    const { aceptaTerminos, ...campos } = DATOS;
    assert.deepEqual(auth().map((l) => [l.ruta, l.body]), [["/auth/register", { ...campos, correo: CORREO }]]);
  });
});
