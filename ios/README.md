# Manga Reader para iOS

Cliente nativo SwiftUI para el servidor local de la app de PC. No es una web:
lee la misma biblioteca y sincroniza el progreso contra el servidor embebido de
Electron por HTTP y WebSocket.

## Requisitos

- macOS con Xcode 15 o superior.
- iOS 16 o superior en el iPhone.
- La app de PC con **Ajustes → Servidor local → Iniciar servidor** activo.
- iPhone y PC en la misma red local.

## Abrir el proyecto

```text
ios/MangaReader/MangaReader.xcodeproj
```

Selecciona el esquema `MangaReader`, elige un simulador o tu iPhone y pulsa
Run. Para instalarlo en un iPhone real, configura tu equipo de desarrollo en
**Signing & Capabilities**.

## Configurar la conexión

1. En el PC, abre **Ajustes → Servidor local**.
2. Copia la URL de la red local, por ejemplo `http://192.168.1.20:47821`.
3. Copia el token.
4. En la app del iPhone, pulsa el indicador de conexión o el botón de ajustes.
5. Pega la URL y el token, y pulsa **Conectar**.

El iPhone pide permiso de red local la primera vez. Si Windows pregunta por el
firewall, permite la conexión en redes privadas.

## Qué incluye esta primera versión

- Biblioteca en cuadrícula con portadas, búsqueda, orden y progreso.
- Detalle del manga con capítulos, favorito y botón para continuar leyendo.
- Lector vertical y horizontal con controles para cambiar de página. Todavía
  no hay zoom por pellizco.
- Guardado de progreso en el servidor con `updatedAt` y `deviceId`.
- WebSocket con reconexión y eventos `hello`, `progress` y `library`.
- Escaneo remoto de la biblioteca desde Ajustes.
- Persistencia de la URL, el token y el identificador del dispositivo en
  `UserDefaults`.

## Verificación automática

El workflow `.github/workflows/ios-build.yml` compila el esquema `MangaReader`
en un runner macOS (Xcode 16.4) y lo arranca en un simulador. Comprueba:

- Compilación sin firma para `generic/platform=iOS Simulator`.
- Instalación y lanzamiento en un iPhone simulado.
- Que la app sigue en ejecución y que la UI se renderiza (captura subida como
  artefacto).

No sustituye una prueba en un iPhone real ni una prueba de red contra el PC.

## Limitaciones conocidas

- Compilado y arrancado en simulador mediante GitHub Actions, pero todavía no
  se ha probado en un iPhone físico ni contra el servidor en una red real con
  firewall.
- El servidor no usa HTTPS. La app permite HTTP local de forma explícita
  (`NSAllowsArbitraryLoads`) porque está pensada para una red doméstica. No la
  uses en una red pública.
- Las páginas se descargan de red; no hay descarga offline ni caché explícita
  más allá de `URLCache`.
- Si el progreso no se puede enviar, el lector no se bloquea, pero tampoco hay
  una cola persistente que lo reenvíe al recuperar la conexión.
- La navegación entre capítulos se hace volviendo al detalle del manga.
- No se pueden importar ni borrar mangas desde el iPhone; eso sigue en el PC.
- El icono es una ilustración simple generada por script; se puede sustituir
  por uno definitivo.

## Contrato del servidor

La API HTTP/WebSocket, la autenticación y las reglas de sincronización están en
[`../docs/server-api.md`](../docs/server-api.md).
