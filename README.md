# Clase privada — Chats con imágenes

Aplicación web (Node + Express + SQLite) donde puedes:

- Crear una **clase privada** (nombre + clave).
- Entrar con **ID de clase + clave**.
- Crear **varios chats** dentro de esa clase.
- En cada chat, **subir imágenes** y ver su galería.

## Requisitos

- Node.js 18+ (recomendado)

## Cómo ejecutar

Instalar dependencias:

```bash
npm install
```

Levantar el servidor:

```bash
npm run dev
```

Abrir en el navegador:

- `http://localhost:3000`

## Datos y subidas

- **Base de datos**: PostgreSQL (configurado con `DATABASE_URL`)
- **Archivos subidos**: carpeta `uploads/` (solo si NO configuras Backblaze B2)

## Notas rápidas

- La autenticación es simple: al iniciar sesión se entrega un **token** guardado en el navegador.
- Las imágenes se sirven desde `/files/:imageId?token=...` y quedan asociadas al chat correspondiente.

## Deploy (Railway) + Backblaze B2 (S3 compatible)

Este repo usa **PostgreSQL** (por `DATABASE_URL`). Las imágenes pueden ir:

- **Local (fallback)**: `uploads/` + `/files/:imageId?token=...`
- **Backblaze B2 (recomendado)**: bucket privado + la API devuelve **URLs firmadas** (no se usa `/files`).

### 1) Backblaze B2

- **Crear bucket**: B2 Cloud Storage → Buckets → Create a Bucket
  - Recomendado: **Private** (tu API devuelve URLs firmadas que expiran).
- **Crear key**: App Keys → Add a New Application Key
  - Guarda: `keyID` y `applicationKey`
  - Anota: **Bucket name**, **Region** (ej: `us-west-004`), **S3 Endpoint** (ej: `https://s3.us-west-004.backblazeb2.com`)

### 2) Variables de entorno

#### Railway (Postgres)

- **DATABASE_URL**: Railway la inyecta al agregar el plugin PostgreSQL.

#### Backblaze B2 (S3)

- **B2_S3_ENDPOINT**: ej `https://s3.us-west-004.backblazeb2.com`
- **B2_REGION**: ej `us-west-004`
- **B2_ACCESS_KEY_ID**: tu `keyID`
- **B2_SECRET_ACCESS_KEY**: tu `applicationKey`
- **B2_BUCKET**: nombre del bucket
- **B2_SIGNED_URL_TTL_SECONDS** (opcional): TTL de URL firmada, default 600 (10 min)

### 3) Cambios de flujo (qué hace la app)

- **POST `/api/chats/:chatId/images`**
  - Recibe el archivo (multer)
  - Si B2 está configurado: sube a B2 (S3) y guarda `b2_bucket` + `b2_key` en DB
  - Si no: guarda en `uploads/` y persiste `storage_name` en DB
- **GET `/api/chats/:chatId/images`**
  - Si la imagen está en B2: devuelve `url` firmada (expira)
  - Si es local: devuelve `url` tipo `/files/:id?token=...`

### 4) Railway (pasos)

- Sube el proyecto a GitHub
- En Railway: New Project → Deploy from GitHub Repo
- Add Plugin → PostgreSQL
- Agrega todas las env vars (`DATABASE_URL` ya viene del plugin + `B2_*`)
- Deploy y prueba la URL pública

