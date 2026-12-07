import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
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
      return { user: { getIdToken: async () => { globalThis.__log.push("getIdToken"); return "firebase-token-" + (++globalThis.__n); } } };
    };
    export const signOut = async () => { globalThis.__log.push("signOut"); };`,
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
  plugins: [{
    name: "firebase-simulado",
    setup(b) {
      b.onResolve({ filter: /^firebase\// }, (a) => ({ path: a.path, namespace: "fb" }));
      b.onLoad({ filter: /.*/, namespace: "fb" }, (a) => ({ contents: firebaseSimulado[a.path], loader: "js" }));
    },
  }],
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
const { api, googleHabilitado, MENSAJES_GOOGLE, mensajeErrorGoogle, obtenerTokenGoogle, loginConGoogle, vincularGoogle, desvincularGoogle, sesionIniciadaConGoogle, borrarToken, guardarToken } = auth;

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
