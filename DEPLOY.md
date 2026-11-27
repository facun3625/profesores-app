# profly — Deploy y desarrollo

| Elemento | Valor |
|---|---|
| API (NestJS) | PM2 `profly-api`, puerto `3000` |
| Web (Next.js) | PM2 `profly-web`, puerto `3001` |
| Base de datos | PostgreSQL en Docker (`profly-db`), puerto local `5437` |
| Proxy | Nginx: `/api` → 3000, el resto → 3001 |
| Repo | `https://github.com/facun3625/profesores-app.git` (rama `main`) |

## En tu computadora

Con Docker Desktop abierto:

```bash
bash dev.sh
```

Abrí <http://localhost:3001> y registrate. La primera vez crea el `.env` solo.

## Actualizar el VPS (de todos los días)

```bash
cd <carpeta de profly>
bash deploy.sh
```

Hace `git pull`, instala, **guarda un backup de la base** en `backups/`, migra, compila y reinicia PM2.

## Primer deploy con este esquema (una sola vez)

El VPS hoy corre todo con Docker. `deploy.sh` hace el cambio a PM2 conservando los datos.

1. Entrar a **la misma carpeta** donde ya está instalada (de eso depende que use la misma base):

   ```bash
   docker inspect profly-db -f '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}'
   cd <la carpeta que muestra>
   ```

2. Requisitos: Node 20.9 o superior y PM2.

   ```bash
   node -v
   pm2 -v        # si no está: npm install -g pm2
   ```

3. Revisar el `.env` (el actual sirve; confirmar estas líneas):

   ```bash
   DB_PASSWORD=...                                   # la que ya está, NO cambiarla
   API_PORT=3000
   WEB_PORT=3001
   NEXT_PUBLIC_API_URL=https://profly.com.ar/api
   ALLOWED_ORIGINS=https://profly.com.ar
   FRONTEND_URL=https://profly.com.ar
   RESEND_API_KEY=...                                # generar una NUEVA (ver abajo)
   ANTHROPIC_API_KEY=                                # opcional, habilita la IA
   ```

4. Bajar el código y desplegar:

   ```bash
   git status                 # no tiene que haber cambios locales en archivos del repo
   git pull origin main
   bash deploy.sh
   ```

   El sitio se corta unos segundos, al reemplazar los contenedores viejos por PM2.

5. Que PM2 arranque solo si se reinicia el servidor (si no estaba hecho):

   ```bash
   pm2 startup && pm2 save
   ```

6. En Nginx, permitir subir PDFs e imágenes (dentro del `server` de profly) y recargar:

   ```nginx
   client_max_body_size 20M;
   ```

   ```bash
   nginx -t && systemctl reload nginx
   ```

Configuración completa de Nginx, por si hace falta rehacerla:

```nginx
server {
    server_name profly.com.ar www.profly.com.ar;
    client_max_body_size 20M;

    location /api {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;   # la generación con IA puede tardar
    }

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    # certbot agrega las líneas de SSL
}
```

## Claves

- **Resend:** la clave anterior quedó escrita en el historial de git. Generar una nueva en
  resend.com, ponerla en el `.env` del VPS y borrar la vieja.
- **IA:** sin `ANTHROPIC_API_KEY` no aparece "Generar con IA" ni "Corregir con foto".
- Después de cambiar el `.env`: `bash deploy.sh`.

## Si algo falla

```bash
pm2 status
pm2 logs profly-api --lines 50
pm2 logs profly-web --lines 50
docker ps | grep profly-db
```

**Restaurar un backup** (reemplaza los datos actuales por los del archivo):

```bash
pm2 stop profly-api
docker exec profly-db psql -U postgres -d postgres -c 'DROP DATABASE profly_db WITH (FORCE)' -c 'CREATE DATABASE profly_db'
gunzip -c backups/<archivo>.sql.gz | docker exec -i profly-db psql -U postgres -d profly_db
pm2 start profly-api
```

(Cambiar `postgres` y `profly_db` si en el `.env` son otros.)
