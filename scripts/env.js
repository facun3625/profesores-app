// Carga el .env de la raíz y arma las variables derivadas.
// Lo usan ecosystem.config.js (PM2), deploy.sh y dev.sh. No necesita dependencias.
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function parseEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const quoted = /^(["'])(.*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    out[m[1]] = value;
  }
  return out;
}

function loadEnv() {
  const env = parseEnvFile(path.join(ROOT, ".env"));

  env.DB_USER = env.DB_USER || "postgres";
  env.DB_NAME = env.DB_NAME || "profly_db";
  env.DB_PORT = env.DB_PORT || "5437";
  env.API_PORT = env.API_PORT || env.PORT || "3000";
  env.WEB_PORT = env.WEB_PORT || "3001";

  // El .env viejo (todo en Docker) apunta al host "db": fuera de Docker se usa el puerto local.
  if (env.DB_PASSWORD && (!env.DATABASE_URL || /@db:\d+\//.test(env.DATABASE_URL))) {
    const user = encodeURIComponent(env.DB_USER);
    const pass = encodeURIComponent(env.DB_PASSWORD);
    env.DATABASE_URL = `postgresql://${user}:${pass}@127.0.0.1:${env.DB_PORT}/${env.DB_NAME}?schema=public`;
  }
  env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID || "";
  return env;
}

module.exports = { loadEnv, ROOT };

// `node scripts/env.js` imprime "export K='v'" para usar con eval en bash.
if (require.main === module) {
  for (const [key, value] of Object.entries(loadEnv())) {
    process.stdout.write(`export ${key}='${String(value).replace(/'/g, `'\\''`)}'\n`);
  }
}
