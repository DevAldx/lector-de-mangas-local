# Changelog

Todos los cambios notables de Manga Reader se documentan en este archivo.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el
versionado sigue [SemVer](https://semver.org/lang/es/).

## [Unreleased]

### Añadido

- Próximas mejoras y correcciones.

## [0.6.3] - 2026-12-22

### Añadido

- Versionado visible del cliente iOS: el IPA se llama `MangaReader-X.Y.Z-unsigned.ipa`, la app aparece en el iPhone como «Manga Reader X.Y.Z» y Ajustes muestra la versión y build sincronizados con el release.
- `scripts/release.mjs` actualiza automáticamente `MARKETING_VERSION` y `CURRENT_PROJECT_VERSION` del proyecto iOS en cada salto de versión.

## [0.6.2] - 2026-12-09

### Añadido

- Próximas mejoras y correcciones.

## [0.6.2] - 2026-12-09

### Añadido

- Soporte nativo **Tailscale** en PC e iOS: detección automática de IP `100.x.x.x`, badge verde en UI, uso prioritario sobre LAN.
- iOS: excepción ATS para red Tailscale (`100.64.0.0/10`) permitiendo conexiones HTTP sin error "requires secure connection".
- iOS: versión visible en Ajustes (`CFBundleShortVersionString` / `CFBundleVersion`).
- iOS: botón "Usar Tailscale" que autocompleta la URL y badge verde "Tailscale activo".
- PC: detección automática de IP Tailscale (`100.64.0.0/10`) aunque la interfaz sea marcada como `internal` por Node.js.
- Endpoint `/api/state` incluye `tailscaleUrl` y `tailscaleActive` para que iOS pueda usar Tailscale prioritario.
- Workflow de release adjunta automáticamente el IPA de iOS a cada release.

### Corregido

- iOS: error "App Transport Security requires secure connection" al conectar vía Tailscale (HTTP).
- iOS: error "could not read response from server" por campos faltantes `tailscaleUrl` / `tailscaleActive` en `/api/state`.
- PC: detección de IP Tailscale funcionando aunque Node.js marque la interfaz como `internal`.

## [0.6.1] - 2026-12-09

### Añadido

- Capturas reales de la app de PC en `docs/screenshots/` y guía de instalación del cliente iOS en `docs/instalar-ios.md`.

### Cambiado

- Cada release etiquetado adjunta automáticamente el IPA sin firmar generado por el workflow de iOS.

## [0.6.0] - 2026-12-06

### Añadido

- Zoom en el lector de PC con Ctrl + rueda (50 %–300 %), anclado al punto exacto bajo el cursor y compatible con los modos vertical y manga.
- Zoom multitáctil en iOS: pellizco de 1x a 4x anclado al gesto, desplazamiento con la imagen ampliada y doble toque para alternar 1x/2.5x.
- Botón para limpiar la caché de actualizaciones antiguas desde Ajustes, disponible solo en la versión instalada.
- Icono real de la aplicación en la barra de título.
- Script `clean:dist` para borrar los artefactos de compilación.

### Corregido

- La medición del ancho de página del modo vertical no se actualizaba al cargar un capítulo, impidiendo redimensionar correctamente al hacer zoom.

## [0.5.0] - 2026-12-05

### Añadido

- Modo segundo plano: cerrar la ventana deja la app en la bandeja del sistema con el servidor encendido, avisando la primera vez. El menú de la bandeja permite volver a abrir la ventana, iniciar o detener el servidor y salir del todo.

## [0.4.0] - 2026-12-05

### Añadido

- Estados de lectura únicos por manga (Nuevo, Pendiente, Leyendo, Completado, En pausa y Abandonado) con etiqueta sobre la portada y cambio inmediato desde la tarjeta o el menú de opciones.
- Endpoint `PUT /api/manga/:id/status` y soporte en el cliente iOS para cambiar el estado sin recargar la biblioteca.
- Menú lateral en iOS con gesto desde el borde, Biblioteca, Favoritos, Historial, Colecciones y Ajustes, además de favorito visible y barra de progreso con porcentaje en cada portada.
- Ajustes de iOS reorganizados por categorías reales (Lectura, Apariencia, Conexión, Servidor, Biblioteca y Dispositivo).

### Cambiado

- Los mangas nuevos se marcan como «Nuevo» y pasan a «Leyendo» al guardar el primer progreso. Los estados elegidos a mano se respetan en lecturas y escaneos posteriores.
- Los estados antiguos se migran automáticamente: con progreso pasan a «Leyendo»; sin progreso, a «Nuevo».
- El icono de iOS usa el mismo logo que la app de PC.

## [0.3.1] - 2026-12-03

### Añadido

- Botón «Añadir mangas» dentro de cada colección para elegir, buscar y marcar mangas de la biblioteca sin salir de ella, con opciones para seleccionar o deseleccionar todos los resultados.

## [0.3.0] - 2026-12-03

### Cambiado

- El modo manga sustituye al horizontal: doble página a pantalla completa (actual a la derecha, siguiente a la izquierda), lectura de derecha a izquierda y giro 3D de la hoja al cambiar de página.

## [0.2.0] - 2026-12-03

### Añadido

- Comprobación de actualizaciones desde GitHub Releases, con descarga y reinicio para instalar.
- Aviso de actualización disponible en la barra lateral y panel de versión en Ajustes.
- Versión instalada visible en Ajustes y junto al botón de Ajustes.
- Flujo de publicación automática con etiquetas `v*` y GitHub Actions.
- Notas de versión generadas desde este changelog.

### Cambiado

- La privacidad ahora indica que la app solo se conecta a GitHub al buscar actualizaciones.

## [0.1.0] - 2026-12-03

### Añadido

- Biblioteca local con portadas, progreso de lectura, favoritos, colecciones, búsqueda e historial.
- Lector de imágenes JPG, PNG y WEBP, archivos CBZ/ZIP y documentos PDF.
- Navegación vertical y horizontal, zoom, pantalla completa, atajos de teclado y memoria de página.
- Importación de PDF bajo demanda: las páginas se generan al leerlas.
- Tema oscuro minimalista, color de acento personalizable e interfaz en español.
- Persistencia local de la biblioteca, el progreso y los ajustes.
