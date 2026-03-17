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

- **Base de datos**: `data.sqlite` (se crea automáticamente)
- **Archivos subidos**: carpeta `uploads/`

## Notas rápidas

- La autenticación es simple: al iniciar sesión se entrega un **token** guardado en el navegador.
- Las imágenes se sirven desde `/files/:imageId?token=...` y quedan asociadas al chat correspondiente.

