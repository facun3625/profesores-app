// Procesos de PM2: API (NestJS) y web (Next.js). La base corre en Docker (docker-compose.yml).
const path = require("path");
const { loadEnv, ROOT } = require("./scripts/env");

const env = loadEnv();
const HOST = env.HOST || "127.0.0.1"; // solo Nginx (en el mismo servidor) llega a la app

module.exports = {
  apps: [
    {
      name: "profly-api",
      cwd: path.join(ROOT, "apps/api"),
      script: "dist/main.js",
      env: { ...env, NODE_ENV: "production", HOST, PORT: env.API_PORT },
    },
    {
      name: "profly-web",
      cwd: path.join(ROOT, "apps/web"),
      script: "node_modules/next/dist/bin/next",
      args: `start -p ${env.WEB_PORT} -H ${HOST}`,
      env: { ...env, NODE_ENV: "production", PORT: env.WEB_PORT },
    },
  ],
};
