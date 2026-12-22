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

- Biblioteca en cuadrícula con portadas, búsqueda, orden, favorito visible,
  estado de lectura y progreso con porcentaje.
- Menú lateral por gesto desde el borde o botón: Biblioteca, Favoritos,
  Historial, Colecciones y Ajustes.
- Detalle del manga con capítulos, estado de lectura, favorito y botón para
  continuar leyendo.
- Ajustes por categorías: lectura, apariencia, conexión, servidor, biblioteca y
  dispositivo.
- Lector vertical y horizontal con controles para cambiar de página.
- Zoom multitáctil en el lector: pellizco con dos dedos (1x–4x) en tiempo real
  y centrado en el punto del gesto, desplazamiento de la página ampliada,
  doble toque para acercar al punto tocado o volver al tamaño original. El
  zoom no interfiere con el cambio de página ni con el desplazamiento vertical.
- Guardado de progreso en el servidor con `updatedAt` y `deviceId`.
- WebSocket con reconexión y eventos `hello`, `progress` y `library`.
- Escaneo remoto de la biblioteca desde Ajustes.
- Persistencia de la URL, el token y el identificador del dispositivo en
  `UserDefaults`.

## Instalar en un iPhone sin Mac (Sideloadly)

El workflow `.github/workflows/ios-ipa.yml` genera un `.ipa` **sin firmar** y lo
adjunta automáticamente a cada release etiquetado. Se puede firmar con una
cuenta de Apple normal desde Windows e instalar por USB; no hace falta un Mac.

**Guía completa paso a paso:** [`../docs/instalar-ios.md`](../docs/instalar-ios.md).

Resumen:

1. Descarga `MangaReader-X.Y.Z-unsigned.ipa` desde la última
   [release](https://github.com/DevAldx/lector-de-mangas-local/releases). El
   nombre del IPA, el de la app en el iPhone (`Manga Reader X.Y.Z`) y la versión
   en Ajustes incluyen todos la versión del release.
2. En Windows instala los controladores de Apple (iTunes clásico descargado de
   apple.com) y [Sideloadly](https://sideloadly.io/).
3. Conecta el iPhone por USB y confía en el PC.
4. Arrastra el `.ipa` a Sideloadly, escribe tu Apple ID y pulsa **Start**.
5. Confía en el perfil en **Ajustes → General → VPN y gestión de
   dispositivos**.
6. Abre la app y permite el acceso a la red local cuando lo pregunte.

Con un Apple ID gratuito la app caduca a los 7 días y hay que volver a
firmarla. Para uso continuado hace falta una cuenta de desarrollador de pago
o reinstalar cada semana.

## Verificación automática

El workflow `.github/workflows/ios-build.yml` compila el esquema `MangaReader`
en un runner macOS (Xcode 16.4) y lo arranca en un simulador. Comprueba:

- Compilación sin firma para `generic/platform=iOS Simulator`.
- Instalación y lanzamiento en un iPhone simulado.
- Que la app sigue en ejecución y que la UI se renderiza (captura subida como
  artefacto).
- El workflow `ios-ipa.yml` compila para dispositivo (`arm64`, sin firma) y
  publica un `.ipa` listo para firmar con Sideloadly.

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
