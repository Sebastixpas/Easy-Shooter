# Cliente Android de Easy Shooter

Cliente WebView para **https://sebastixpasdev.prod.page/**. La web proporciona el inicio de sesión, el menú y el juego; Android no almacena credenciales nativamente ni añade un puente JavaScript. Requiere conexión a Internet, Android 6.0 (API 23) o superior y una versión actualizada de Android System WebView/Chrome.

## Arquitectura y restricciones

- Solo se mantienen en WebView navegaciones HTTPS al host exacto `sebastixpasdev.prod.page` en el puerto predeterminado o 443. Los enlaces HTTPS a otros hosts se abren en una app externa únicamente cuando existe un gesto de usuario; redirecciones externas automáticas, esquemas especiales y HTTP se bloquean. El login que requiera redirección OAuth externa o cookies de terceros podría no funcionar sin revisar explícitamente esta política.
- JavaScript, DOM storage y cookies propias están habilitados; se bloquean cookies de terceros, contenido mixto, acceso a archivos y contenido local. No se ignoran errores TLS. Los subrecursos HTTPS remotos siguen sujetos a las políticas de seguridad de la web y WebView; la lista de hosts restringe las **navegaciones**, no todo el tráfico de red.
- Audio/vídeo permiten reproducción sin gesto dentro de las restricciones de WebView; no se conceden permisos de cámara o micrófono. Las ventanas emergentes y cargas de archivos no están implementadas. Las funciones del juego, WebGL, orientación, pantalla completa, audio y controles táctiles dependen de la web, del dispositivo y de su WebView; no se garantiza pointer lock ni bloqueo de orientación. El modo inmersivo se activa cuando WebView entrega una vista de pantalla completa y se revierte al salir.
- Atrás cierra primero la vista de pantalla completa, luego recorre el historial y finalmente sale. Los errores de carga principal y TLS muestran reintento. No hay modo offline garantizado; se conservan los datos web propios en el almacenamiento de WebView, no en backups de Android.

## Compilar APK de depuración

Instala JDK 17 y Android SDK Platform 35 y Build Tools compatibles mediante Android Studio/SDK Manager. Configura `ANDROID_HOME` apuntando al SDK o crea `local.properties` en esta carpeta con `sdk.dir=/ruta/al/Android/Sdk`. Se necesita acceso de red a repositorios Google/Maven y Gradle al compilar por primera vez.

```sh
cd android-app
./gradlew :app:assembleDebug
```

Windows: `gradlew.bat :app:assembleDebug`. La salida esperada es `app/build/outputs/apk/debug/app-debug.apk`; Gradle la firma automáticamente con la clave de depuración local. Instala con `adb install -r app/build/outputs/apk/debug/app-debug.apk`. El wrapper fija Gradle 8.9 y verifica el SHA-256 de la distribución. Android Studio también puede importar esta carpeta como proyecto Gradle.

## Compilar y firmar para distribución

Protege y respalda el keystore fuera del repositorio. Perderlo puede impedir actualizar instalaciones existentes. Ejemplo con las herramientas del JDK y del Android SDK, sin incluir contraseñas en archivos del proyecto:

```sh
keytool -genkeypair -v -keystore /ruta/privada/easy-shooter.jks -alias easy-shooter -keyalg RSA -keysize 3072 -validity 10000
./gradlew :app:assembleRelease
# Usa zipalign y apksigner de $ANDROID_HOME/build-tools/<version>/
zipalign -p -f 4 app/build/outputs/apk/release/app-release-unsigned.apk app/build/outputs/apk/release/app-release-aligned.apk
apksigner sign --ks /ruta/privada/easy-shooter.jks --ks-key-alias easy-shooter --out app/build/outputs/apk/release/easy-shooter-release.apk app/build/outputs/apk/release/app-release-aligned.apk
apksigner verify --verbose app/build/outputs/apk/release/easy-shooter-release.apk
```

`keytool` y `apksigner` solicitan las contraseñas de forma interactiva; usa rutas y herramientas equivalentes en Windows. Valida el APK en dispositivos reales antes de distribuirlo: login y persistencia, menú, conexión de partida, audio, interacción táctil, pantalla completa, atrás, pérdida de red, certificados, enlaces externos y rotación. La firma de depuración no es para distribución.
