# Instalar Manga Reader en el iPhone

El cliente de iOS se distribuye como un archivo **IPA sin firmar**. Apple exige una firma
para instalar apps fuera de la App Store, así que hay que firmarlo con tu propio Apple ID
gratuito desde Windows (o desde un Mac). Con una cuenta gratuita la app caduca a los
**7 días** y hay que volver a instalarla; no hace falta pagar nada.

## Requisitos

- Un iPhone con iOS 16 o superior.
- Un PC con Windows y cable USB.
- [iTunes](https://www.apple.com/itunes/download/win64) instalado (versión de escritorio de
  Apple, no la de Microsoft Store) o los drivers de Apple Devices.
- [Sideloadly](https://sideloadly.io/) instalado en el PC.
- Un Apple ID (puede ser gratuito).

## 1. Descargar el IPA

1. Abre la página de releases:
   <https://github.com/DevAldx/lector-de-mangas-local/releases>
2. En la última versión, descarga **`MangaReader-X.Y.Z-unsigned.ipa`** (por ejemplo
   `MangaReader-0.6.3-unsigned.ipa`).

El nombre del archivo, el nombre de la app en la pantalla de inicio
(`Manga Reader X.Y.Z`) y la versión en Ajustes coinciden con la versión del
release, para que sepas siempre qué build tienes instalada.

Guarda el archivo en una carpeta fácil de encontrar, por ejemplo el Escritorio.

## 2. Preparar el iPhone

1. Conecta el iPhone al PC con el cable USB.
2. En el iPhone pulsa **Confiar** cuando pregunte si confías en este ordenador.
3. Desbloquea el iPhone y déjalo en la pantalla de inicio durante la instalación.

## 3. Firmar e instalar con Sideloadly

1. Abre **Sideloadly**.
2. Arrastra `MangaReader-X.Y.Z-unsigned.ipa` a la ventana, o pulsa el icono del IPA y selecciónalo
   (borra antes cualquier IPA antiguo que quede cargado en Sideloadly).
3. Comprueba que el dispositivo del iPhone aparece en **iDevice**.
4. Escribe tu **Apple ID** en el campo correspondiente.
5. Pulsa **Start**.
6. Si aparece un aviso de contraseña, introduce la contraseña de tu Apple ID. Si tienes
   verificación en dos pasos, Sideloadly pedirá el código que llega al iPhone o un
   **app-specific password** creado en <https://appleid.apple.com>.
7. Espera a que termine. Al final debe aparecer **Done**.

> Si Sideloadly falla al conectar, cierra iTunes y vuelve a abrirlo, o reinstala los
> drivers de Apple. También puedes probar otro cable o puerto USB.

## 4. Confiar en la app en el iPhone

La primera vez que abras Manga Reader, iOS dirá que el desarrollador no es de confianza:

1. Ve a **Ajustes → General → VPN y gestión de dispositivos**.
2. En **Aplicaciones de desarrollador**, toca tu Apple ID.
3. Pulsa **Confiar en "<tu Apple ID>"** y confirma.
4. Abre Manga Reader de nuevo.

## 5. Conectar con el servidor del PC

La app del iPhone lee la biblioteca del PC, así que el PC debe estar encendido y con el
servidor local activo:

1. En la app del PC, abre **Ajustes → Servidor local** y pulsa **Iniciar**.
2. Anota la **URL** y el **token** (botón *Copiar* junto a cada uno).
3. Si tienes **Tailscale** activo en el PC, usa la URL `http://100.x.x.x:47821`: funciona
   en datos móviles y en cualquier red. Si no, conecta ambos dispositivos a la misma Wi-Fi.
4. En la app del iPhone, abre **Ajustes → Servidor**, introduce la URL y el token
   (o pulsa **Usar Tailscale** si aparece el badge verde) y pulsa **Conectar**.
5. La biblioteca aparecerá y el progreso se sincronizará.

> Si no conecta: comprueba que el servidor está encendido, que la URL y el token son los
> actuales y que el iPhone tiene instalado el IPA de la última versión (el nombre de la app
> en la pantalla de inicio y la versión en Ajustes lo indican).

## Caducidad y actualizaciones

- La instalación con Apple ID gratuito caduca a los **7 días**. Cuando la app deje de
  abrirse, repite los pasos 3–4 con el IPA más reciente.
- Para actualizar a una versión nueva, descarga el IPA del release nuevo y vuelve a
  firmarlo e instalarlo con Sideloadly. El progreso se guarda en el PC, no en el iPhone.
- Alternativas a Sideloadly: **AltStore** o **SideStore**, que renuevan la app
  automáticamente mientras el PC esté disponible.

## Notas

- El IPA es **sin firmar**: no contiene ningún certificado de desarrollador. La firma la
  genera Sideloadly con tu Apple ID en tu propio equipo.
- El código del cliente iOS está en [`ios/`](../ios/README.md) y se puede compilar con
  Xcode en un Mac si prefieres instalarlo desde ahí.
