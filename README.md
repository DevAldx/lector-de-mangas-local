# Manga Reader

Lector de mangas de escritorio, local y sin conexión. Interfaz oscura minimalista en español, con biblioteca, progreso de lectura, favoritos, colecciones, búsqueda e historial.

## Características

- **Biblioteca local** con portadas, nombre, último capítulo leído y porcentaje de progreso.
- **Importación** de carpetas con imágenes o capítulos, y de archivos CBZ/ZIP o PDF.
- **Lector** vertical o manga (doble página de derecha a izquierda, con giro 3D), zoom, pantalla completa, navegación por teclado y ratón.
- **Memoria de lectura**: al abrir un manga continúa en la última página leída.
- **Estados de lectura** únicos por manga (Nuevo, Pendiente, Leyendo, Completado, En pausa y Abandonado) con etiqueta de color sobre la portada y cambio inmediato desde la tarjeta o el menú de opciones. Un manga nuevo pasa a «Leyendo» al guardar el primer progreso, y los cambios manuales se respetan en lecturas y escaneos posteriores.
- **Favoritos, colecciones e historial** de lecturas recientes. Las colecciones se llenan desde la propia colección con el botón «Añadir mangas» (con buscador y selección múltiple) o desde el menú de opciones de cada manga.
- **Búsqueda y orden** por nombre o última lectura.
- **Ajustes** de color de acento y modo de lectura, guardados automáticamente.
- **Actualizaciones desde GitHub** con aviso de versión nueva, descarga e instalación desde la propia app.
- **Servidor local opcional** HTTP + WebSocket para compartir la misma biblioteca y el progreso con la app del iPhone en la red local. Se activa desde Ajustes y no afecta a la lectura local cuando está apagado.
- **Segundo plano**: al cerrar la ventana la app queda en la bandeja del sistema con el servidor encendido, así la conexión con el iPhone no se corta. Desde el icono de la bandeja se reabre la ventana, se controla el servidor o se sale del todo.
- **Local por defecto**: no hay cuentas ni servicios externos. Los ajustes y el progreso se guardan en el equipo y la app solo se conecta a GitHub si buscas una actualización o a tu red si activas el servidor local.

Formatos de página admitidos: JPG, JPEG, PNG y WEBP. Formatos de archivo: CBZ, ZIP y PDF. Los PDF se importan al instante: sus páginas se convierten a imágenes en la caché local a medida que se van leyendo.

## Capturas

![Biblioteca de Manga Reader](docs/screenshots/biblioteca.png)

| Lector vertical | Zoom con Ctrl + rueda | Modo manga |
| --- | --- | --- |
| ![Lector vertical](docs/screenshots/lector-vertical.png) | ![Zoom](docs/screenshots/lector-zoom.png) | ![Modo manga](docs/screenshots/lector-manga.png) |

## Uso

```bash
npm.cmd install
npm.cmd run dev
```

En PowerShell este proyecto usa `npm.cmd` para evitar las restricciones de ejecución de scripts. En otras consolas puede usarse `npm`.

### Comandos

| Comando | Descripción |
| --- | --- |
| `npm.cmd run dev` | Inicia la aplicación en modo desarrollo. |
| `npm.cmd run build` | Compila main, preload y renderer en `out/`. |
| `npm.cmd run start` | Abre la compilación de producción. |
| `npm.cmd run typecheck` | Comprueba los tipos con TypeScript. |
| `npm.cmd test` | Ejecuta las pruebas unitarias con Vitest. |
| `npm.cmd run test:e2e` | Ejecuta la prueba de interfaz con Playwright. |
| `npm.cmd run dist` | Genera el instalador NSIS y la versión portable en `dist/`. |
| `npm.cmd run clean:dist` | Borra la carpeta de artefactos generados `dist/` para liberar espacio antes de compilar. |
| `npm.cmd run release:patch` | Publica un parche: mueve `[Unreleased]`, sube la versión, crea commit y etiqueta. |
| `npm.cmd run release:minor` | Publica una versión menor con el mismo flujo. |
| `npm.cmd run release:major` | Publica una versión mayor con el mismo flujo. |
| `npm.cmd run release:notes` | Genera `release-notes.md` desde `CHANGELOG.md`. |
| `npm.cmd run check-version` | Comprueba que la etiqueta actual coincide con `package.json`. |

La prueba E2E usa la compilación existente en `out/`, así que conviene ejecutar `npm.cmd run build` antes.

## Servidor local

En **Ajustes → Servidor local** puedes iniciar un servidor HTTP + WebSocket que sirve la misma biblioteca del lector. Está pensado para que una app nativa en el iPhone lea los mismos mangas y sincronice el progreso en tiempo real.

- Escucha en la red local en el puerto configurado (por defecto `47821`).
- Requiere un token que se muestra, copia y renueva desde Ajustes.
- Permite elegir una carpeta raíz con varios mangas, escanearla y vigilarla para detectar mangas y capítulos nuevos sin perder el progreso.
- El servidor es la fuente de verdad del progreso: cada escritura puede llevar `updatedAt` y `deviceId`, y las escrituras antiguas se ignoran.
- Si el servidor está apagado, el lector de PC sigue funcionando con normalidad.

El contrato completo de endpoints, autenticación, WebSocket y sincronización está en [`docs/server-api.md`](docs/server-api.md).

## Cliente para iPhone

El cliente nativo SwiftUI está en [`ios/`](ios/README.md). Se abre con `ios/MangaReader/MangaReader.xcodeproj` en un Mac con Xcode y se conecta al servidor local usando la URL de la red y el token que muestra la app del PC.

Incluye biblioteca con menú lateral por gesto (Biblioteca, Favoritos, Historial, Colecciones y Ajustes), búsqueda, detalle de manga, estados de lectura, lector vertical/manga, favoritos visibles, progreso por WebSocket y escaneo remoto. El workflow de GitHub Actions compila el proyecto y lo arranca en un simulador, y también genera el `.ipa` sin firmar que se adjunta automáticamente a cada release.

**Instalación en el iPhone:** sigue la guía paso a paso [`docs/instalar-ios.md`](docs/instalar-ios.md) (Sideloadly, confianza del certificado y conexión con el servidor del PC).

### Instalación en Windows

`npm.cmd run dist` genera:

- `dist/Manga-Reader-0.6.0-x64-setup.exe`: instalador con acceso directo.
- `dist/Manga-Reader-0.6.0-x64-portable.exe`: versión portable sin instalación.

La compilación no está firmada digitalmente, por lo que Windows puede mostrar un aviso de SmartScreen.

## Actualizaciones y versiones

La versión instalada se muestra en **Ajustes → Versión y actualizaciones** y junto al botón de Ajustes. La app consulta GitHub unos segundos después de arrancar y también permite buscar, descargar e instalar una actualización manualmente. El aviso de versión nueva aparece en la barra lateral.

- **Instalador**: se actualiza solo desde GitHub Releases y se reinicia para aplicar la versión nueva.
- **Versión portable**: no se actualiza automáticamente; usa **Ver versiones** para descargar la nueva compilación.

El proyecto usa [versionado semántico](https://semver.org/lang/es/): `MAJOR.MINOR.PATCH`. Las versiones se publican con etiquetas `v0.2.0`, `v0.3.0`, etc.

### Publicar una versión

1. Añade los cambios a la sección `[Unreleased]` de `CHANGELOG.md` y confirma el trabajo:

   ```bash
   git add -A
   git commit -m "Describe tus cambios"
   ```

2. Ejecuta el salto de versión correspondiente, por ejemplo:

   ```bash
   npm.cmd run release:minor
   ```

   El script comprueba que el árbol esté limpio, mueve las notas de `[Unreleased]` a una sección con la fecha, actualiza `package.json` y `package-lock.json`, y crea el commit `chore(release): vX.Y.Z` con su etiqueta.
3. Sube el commit y la etiqueta:

   ```bash
   git push --follow-tags
   ```

La etiqueta activa `.github/workflows/release.yml`, que comprueba que la etiqueta coincide con `package.json`, ejecuta tipos y pruebas, genera los instaladores y publica un release de GitHub con los `.exe`, `latest.yml` y el `.blockmap`. A partir de ahí, las apps instaladas detectan la versión nueva.

## Cómo organiza los archivos

- Una **carpeta con subcarpetas de imágenes, archivos CBZ/ZIP o PDF** se importa como un manga; cada subcarpeta o archivo se convierte en un capítulo.
- Una **carpeta con imágenes sueltas** se importa como un manga de un solo capítulo.
- Las **imágenes sueltas junto a capítulos** se agrupan en el capítulo «Sueltos».
- Cada **archivo CBZ/ZIP o PDF** importado por separado se convierte en un manga con el capítulo «Capítulo 1».

Al importar un CBZ/ZIP se extraen sus páginas. En un PDF solo se leen el número de páginas y sus dimensiones, y se genera la portada; el resto de páginas se renderizan como JPEG cuando el lector las pide. Ambos procesos usan una caché local con nombres generados. Los archivos originales nunca se modifican. Al eliminar un manga solo se borra su copia en caché y su progreso.

> **Nota:** como las páginas de un PDF se generan bajo demanda, el PDF original debe permanecer en su ubicación. Si lo mueves o lo borras, vuelve a importarlo.

Los datos se guardan en el directorio `userData` de Electron (normalmente `%APPDATA%\Manga Reader`):

```text
Manga Reader/
└── library/
    ├── state.json   # biblioteca, progreso, colecciones y ajustes
    ├── server.json  # configuración del servidor local (opcional)
    └── cache/       # páginas extraídas de CBZ/ZIP o generadas desde PDF
```

Para usar otro directorio de datos (por ejemplo en pruebas), define `MANGA_READER_DATA_DIR` antes de iniciar la aplicación.

## Atajos del lector

| Tecla | Acción |
| --- | --- |
| `←` / `→` | Siguiente / anterior doble página en modo manga (se lee de derecha a izquierda). |
| `↑` / `↓` | Desplazamiento suave en modo vertical. |
| `Av Pág` / `Re Pág`, `Espacio` | Avanzar / retroceder en el capítulo. |
| `Inicio` / `Fin` | Primera / última página. |
| `+` / `-` | Aumentar / reducir zoom. |
| `0` | Restablecer zoom al 100 %. |
| `F` | Activar / salir de pantalla completa. |
| `Esc` | Salir de pantalla completa o volver a la biblioteca. |

En modo manga la página actual se muestra a la derecha y la siguiente a la izquierda. También se puede navegar con los botones laterales que aparecen al pasar el ratón: el botón izquierdo avanza y el derecho retrocede. Cada cambio de doble página gira la hoja como en un tomo de papel.

## Arquitectura

```text
src/
├── main/                  # Proceso principal de Electron
│   ├── index.ts           # Ciclo de vida y ventana sin marco
│   ├── ipc.ts             # Canales IPC tipados
│   ├── updater.ts         # Actualizaciones desde GitHub Releases
│   ├── protocol.ts        # Esquema seguro mreader:// para imágenes
│   ├── server/            # Servidor HTTP + WebSocket y su configuración
│   └── library/
│       ├── store.ts       # Persistencia atómica, eventos y arbitraje de progreso
│       ├── importer.ts    # Detección de capítulos y extracción CBZ/ZIP o PDF
│       ├── media.ts       # Tipos MIME y envío de imágenes reutilizable
│       ├── pdf.ts         # Renderizado de páginas PDF a imágenes JPEG
│       └── types.ts       # Modelos internos con rutas y dimensiones
├── preload/               # Puente contextBridge con API tipada
├── renderer/              # Interfaz React 19 + TypeScript
│   ├── src/
│   │   ├── components/    # Barras, tarjetas, modales y menús
│   │   ├── screens/       # Biblioteca, historial y lector
│   │   ├── state/         # Biblioteca, servidor, avisos y actualizaciones
│   │   ├── styles/        # Sistema visual y estilos del lector
│   │   └── lib/           # Colores, formato y errores
│   └── index.html
└── shared/                # Tipos, contrato IPC y utilidades comunes
```

Decisiones principales:

- **Electron + electron-vite + React + TypeScript** para una aplicación de escritorio sin toolchain nativo.
- **Sin base de datos**: un único `state.json` con escritura atómica y guardado diferido.
- **Aislamiento**: `contextIsolation`, `sandbox` y preload con una API mínima; no hay `nodeIntegration` en el renderer.
- **Imágenes fuera del renderer**: un esquema privilegiado `mreader://` resuelve únicamente rutas registradas en la biblioteca, evitando exponer el sistema de archivos.
- **Caché de archivos comprimidos** con nombres de página generados para evitar rutas maliciosas dentro de un ZIP.
- **PDF bajo demanda**: `pdfjs-dist` y `@napi-rs/canvas` renderizan cada página solo cuando se solicita, con un límite de trabajos simultáneos y una caché de documentos abiertos. El lector sigue usando imágenes y el mismo esquema seguro `mreader://`, y la importación de PDF grandes deja de bloquearse.
- **Actualizaciones con electron-updater**: `electron-builder` genera `app-update.yml` y `latest.yml` a partir de la configuración `publish`, y la app compara su versión con el último release de GitHub.
- **Servidor sobre el mismo store**: `node:http` + `ws` añaden red sin duplicar la biblioteca; el servidor y el renderer leen y escriben el mismo `LibraryStore`, con arbitraje por `updatedAt` y `deviceId` y eventos en tiempo real.
- **Dependencias de ejecución acotadas**: `adm-zip`, `image-size`, `pdfjs-dist`, `@napi-rs/canvas`, `electron-updater`, `lucide-react`, React, ReactDOM, `ws` y `chokidar`.

## Pruebas

- `tests/unit`: utilidades de texto, persistencia, colecciones, progreso, importación de carpetas, CBZ y PDF, y servidor HTTP/WebSocket (autenticación, portadas, arbitraje de progreso y eventos).
- `tests/e2e`: flujo completo con una instancia real de Electron: importación de carpetas, CBZ y PDF, biblioteca, búsqueda, orden, lector vertical y manga (doble página de derecha a izquierda con giro 3D), zoom, pantalla completa, memoria de página, favoritos, colecciones, ajustes, historial, persistencia tras reiniciar, borrado y arranque del servidor local con token.

Las capturas de la prueba E2E se guardan en `test-results/` y sirven como comprobación visual de cada pantalla.
