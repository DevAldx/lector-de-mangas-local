# API del servidor local de Manga Reader

El servidor HTTP/WebSocket vive dentro de la app Electron. No es un producto
aparte: usa el mismo `LibraryStore`, el mismo `state.json` y la misma caché de
páginas. Si el servidor está apagado, el lector de PC sigue funcionando con
normalidad.

Esta API existe para que un cliente nativo (por ejemplo, una app SwiftUI en el
iPhone) pueda leer la misma biblioteca y sincronizar el progreso.

## Activación

1. Abre **Ajustes → Servidor local**.
2. Pulsa **Iniciar servidor**.
3. Elige la **carpeta de mangas**. La app detecta una carpeta por manga o una
   carpeta de manga con capítulos dentro.
4. Copia la URL de la red local (`http://192.168.x.x:47821`) y el token.

El puerto por defecto es `47821`. Se puede cambiar entre `1024` y `65535`.
El servidor escucha en `0.0.0.0`, así que el firewall de Windows debe permitir
la conexión en la red privada.

## Autenticación

Todas las rutas salvo `/api/health` requieren el token:

```http
Authorization: Bearer <token>
```

Las imágenes también aceptan el token en la URL, pensando en componentes que
no permiten cabeceras personalizadas con facilidad:

```text
http://192.168.1.20:47821/api/cover/<mangaId>?token=<token>
```

Renovar el token en Ajustes desconecta a los dispositivos actuales.

## Endpoints

### Público

| Método | Ruta | Respuesta |
| --- | --- | --- |
| GET | `/api/health` | `{ ok, name, version }` |

### Biblioteca

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/state` | Estado completo: mangas, colecciones, historial y ajustes |
| GET | `/api/manga/:mangaId` | Un manga con sus capítulos y `lastRead` |
| GET | `/api/chapter/:mangaId/:chapterId` | Metadatos del capítulo y tamaño de cada página |
| GET | `/api/cover/:mangaId` | Imagen de portada |
| GET | `/api/page/:mangaId/:chapterId/:index` | Imagen de una página (índice basado en 0) |
| POST | `/api/favorite/:mangaId` | Alterna el favorito y devuelve el estado |
| PUT | `/api/manga/:mangaId/status` | Cambia el estado de lectura y devuelve el manga |

### Estados de lectura

Cada manga tiene un único `status`: `new`, `pending`, `reading`, `completed`,
`paused` o `dropped`. Los mangas sin estado se migran a `new`, o a `reading` si
ya tenían progreso guardado.

```http
PUT /api/manga/<mangaId>/status
Content-Type: application/json

{ "status": "completed" }
```

Un cambio manual del usuario tiene prioridad: leer un manga no vuelve a
cambiarlo y los escaneos conservan el estado. La única transición automática es
`new → reading` la primera vez que se guarda progreso.

Las respuestas de manga usan rutas relativas para las portadas:

```json
{
  "id": "…",
  "title": "One Piece",
  "coverUrl": "/api/cover/…",
  "chapters": [{ "id": "…", "title": "Capítulo 1", "pageCount": 18 }],
  "lastRead": null,
  "status": "new"
}
```

El cliente debe anteponer la URL base y el token a `coverUrl` y construir las
páginas con:

```text
<base>/api/page/<mangaId>/<chapterId>/<index>?token=<token>
```

### Progreso

```http
POST /api/progress
Content-Type: application/json

{
  "mangaId": "…",
  "chapterId": "…",
  "page": 12,
  "updatedAt": 1765000000000,
  "deviceId": "iphone-de-ana"
}
```

Reglas:

- El servidor es la fuente de verdad.
- Si se envía `updatedAt`, la escritura se ignora cuando es más antigua que el
  progreso ya guardado (`onlyIfNewer`).
- La respuesta incluye `applied: true` o `applied: false`.
- `deviceId` se guarda en `lastRead` y se devuelve al cliente.
- Si no se envía `updatedAt`, el servidor usa `Date.now()`.

### Colecciones y ajustes

| Método | Ruta | Cuerpo |
| --- | --- | --- |
| GET | `/api/collections` | — |
| POST | `/api/collections` | `{ "name": "Shōnen" }` |
| DELETE | `/api/collections/:collectionId` | — |
| PUT | `/api/manga/:mangaId/collections` | `{ "collectionIds": ["…"] }` |
| PUT | `/api/settings` | `{ "accent", "readingMode", "sortBy" }` |

### Escaneo

| Método | Ruta | Descripción |
| --- | --- | --- |
| POST | `/api/scan` | Escanea la carpeta configurada: importa mangas nuevos y actualiza los que cambiaron |
| GET | `/api/scan` | `{ scanning, root }` |

La respuesta de `POST /api/scan` es:

```json
{ "imported": 3, "updated": 1, "skipped": 1, "errors": [] }
```

`updated` cuenta los mangas ya importados cuyo contenido cambió (por ejemplo,
capítulos nuevos). La actualización conserva el id del manga, el progreso de
los capítulos que siguen existiendo y el historial.

## WebSocket

Conecta a:

```text
ws://192.168.1.20:47821/ws?token=<token>
```

El token también puede ir en la cabecera `Authorization`.

Mensajes del servidor:

```json
{ "type": "hello", "state": { "mangas": [], "collections": [], "history": [], "settings": {} }, "server": { "name": "Manga Reader", "version": "0.3.1" } }
{ "type": "progress", "update": { "manga": {}, "history": {}, "applied": true } }
{ "type": "library", "state": { "mangas": [], "collections": [], "history": [], "settings": {} } }
{ "type": "pong", "at": 1765000000000 }
```

El cliente puede enviar:

```json
{ "type": "ping" }
```

El servidor envía `progress` cuando cambia el progreso (local o remoto) y
`library` cuando cambia la biblioteca, las colecciones, los favoritos o los
ajustes. Las portadas dentro de los eventos también llegan como rutas
relativas `/api/cover/…`.

## Ejemplo mínimo en SwiftUI

```swift
struct ServerClient {
    let baseURL: URL
    let token: String

    func state() async throws -> LibraryState {
        var request = URLRequest(url: baseURL.appending(path: "api/state"))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(LibraryState.self, from: data)
    }

    func coverURL(for manga: Manga) -> URL? {
        guard let path = manga.coverUrl else { return nil }
        var components = URLComponents(url: baseURL.appending(path: path), resolvingAgainstBaseURL: false)
        components?.queryItems = [URLQueryItem(name: "token", value: token)]
        return components?.url
    }
}
```

Para WebSocket en iOS 15+ se puede usar `URLSessionWebSocketTask` con la
cabecera `Authorization` o con `?token=` en la URL.

## Limitaciones actuales

- No hay HTTPS. Pensado para red local de confianza; el token evita accesos
  casuales, no sustituye TLS en una red pública.
- La importación, el borrado de mangas y la elección de carpeta se hacen en el
  PC. La API remota permite leer, sincronizar progreso, favoritos, estados de
  lectura y colecciones.
- No hay paginación ni descarga offline en la API.
- Las páginas de PDF se generan bajo demanda en el servidor la primera vez.
- El servidor debe estar encendido para que un cliente remoto vea cambios.
- El arbitraje depende de los relojes de los dispositivos (`updatedAt`); no hay
  sincronización de reloj ni versiones monotónicas.
