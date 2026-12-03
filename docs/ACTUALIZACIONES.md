# Cómo se actualizan los clientes de WARPATH

Hay tres clientes: **AppImage** (Linux), **instalador `.exe`** (Windows) y **APK** (Android). Todos comparten **una sola versión** (`desktop/package.json`).

## Qué hace posible actualizar

| Plataforma | Debe mantenerse igual en todas las versiones | Debe crecer |
|---|---|---|
| Android | `applicationId` (`dev.sebastixpas.easyshooter`) y **la clave de firma** | `versionCode` (se calcula: `mayor·1.000.000 + menor·1.000 + parche`) |
| Windows | `appId` y el **GUID** del instalador (`build.nsis.guid`), instalación **por usuario** | `version` |
| Linux | `appId` | `version` |

**La clave de firma de Android es insustituible.** Está en `~/.config/warpath/android-signing/` (`warpath-release.jks` + `keystore.pass`). Si se pierde, **ningún teléfono podrá actualizar**: habría que desinstalar y reinstalar. Haz una copia de seguridad fuera de este equipo.

Contrato de versiones: `mayor ≤ 2146`, `menor ≤ 999`, `parche ≤ 999`, sin ceros a la izquierda.

## Cómo avisa el servidor

`GET /api/client-version?platform=linux-x64 | win32-x64 | android` devuelve `latestVersion`, `minimumVersion` y `downloadUrl`.

- Instalada **≥ mínima** → entra (aunque haya una más nueva).
- Instalada **< mínima** → **actualización obligatoria** con botón de descarga.
- Sin respuesta válida → **no entra** (falla cerrado).
- El enlace solo se anuncia si esa versión está en `published` (`server/client-version.js`), para no enviar a nadie a un 404.

## Publicar una versión nueva (paso a paso)

1. Sube la versión en `desktop/package.json` (la usan los tres clientes).
2. En `server/client-version.js`: pon la nueva en `published` y en `bundledLatest`. **No** subas `bundledMinimum` todavía.
3. `WARPATH_SERVER=https://tu-servidor tools/release.sh` (compila los tres, comprueba la firma y genera `SHA256SUMS`).
4. Publica los **tres archivos** en GitHub Releases con el nombre exacto `WARPATH-X.Y.Z-x86_64.AppImage`, `WARPATH-Setup-X.Y.Z.exe`, `WARPATH-X.Y.Z.apk`.
5. Despliega el servidor. Solo ahora los clientes verán la versión nueva.
6. Cuando quieras forzar la actualización, sube `bundledMinimum` (o `MIN_VERSION`).

## Límites reales

- **La dirección del servidor va fija en cada instalación.** Un cliente instalado no puede cambiar de servidor: si el servidor viejo desaparece, ese cliente no podrá enterarse de ninguna versión nueva y habrá que reinstalar a mano. Mantén el servidor actual vivo hasta que casi todos hayan actualizado.
- Las actualizaciones **no son automáticas**: el cliente avisa y abre la descarga cuando el usuario pulsa el botón. Solo es obligatoria cuando la mínima supera a la instalada.
- Windows y Android **no están firmados con un certificado reconocido** (Windows mostrará SmartScreen; Android pedirá permitir fuentes desconocidas).
- iOS y macOS no están soportados.
