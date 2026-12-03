#!/usr/bin/env bash
# Compila AppImage, instalador de Windows y APK de UNA misma versión y comprueba que sean actualizables.
# Uso: WARPATH_SERVER=https://tu-servidor tools/release.sh
# Requisitos: Docker, ~/.config/warpath/android-signing/{warpath-release.jks,keystore.pass}
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./desktop/package.json').version")
SERVER=${WARPATH_SERVER:-https://sebastixpasdev.prod.page}
KS=${WARPATH_SIGNING_DIR:-$HOME/.config/warpath/android-signing}
OUT=dist-release/$VERSION
echo "== WARPATH $VERSION · servidor $SERVER"

# 1) Reglas que hacen posible actualizar: se comprueban ANTES de compilar nada.
[ -f "$KS/warpath-release.jks" ] && [ -f "$KS/keystore.pass" ] || { echo "Falta la clave de firma de Android en $KS (sin ella no se podrá actualizar nunca)"; exit 1; }
node --input-type=module -e "
import {compareVersions,clientVersionPolicy} from './server/client-version.js';
const v='$VERSION'; if(compareVersions(v,'0.0.0')===null){console.error('Versión fuera del contrato (mayor<=2146, menor<=999, parche<=999): '+v);process.exit(1)}
const p=clientVersionPolicy({}, 'android'); if(compareVersions(p.latestVersion,v)<0){console.error('El servidor anuncia '+p.latestVersion+' < '+v+'. Actualiza server/client-version.js (bundledLatest y published) ANTES de publicar.');process.exit(1)}
"
npm test --silent >/dev/null && npm test --prefix desktop --silent >/dev/null && echo "pruebas OK"

mkdir -p "$OUT"
# 2) Linux
( cd desktop && WARPATH_SERVER=$SERVER npm run dist:linux >/tmp/rel-linux.log 2>&1 ) && cp "desktop/dist/WARPATH-$VERSION-x86_64.AppImage" "$OUT/"
# 3) Windows (NSIS por usuario, GUID fijo)
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp/es-home -e WINEPREFIX=/tmp/es-home/wine -e ELECTRON_BUILDER_CACHE=/tmp/es-home/cache -e WARPATH_SERVER=$SERVER \
  -v "$PWD:/project" -w /project/desktop electronuserland/builder:wine bash -lc 'mkdir -p "$HOME"; node build-bundle.cjs >/dev/null && npx electron-builder --win nsis --x64 >/tmp/rel-win.log 2>&1' && cp "desktop/dist/WARPATH-Setup-$VERSION.exe" "$OUT/"
# 4) Android firmado con la clave estable
mkdir -p ~/.cache/warpath-android
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/cache -e ANDROID_HOME=/cache/sdk -e GRADLE_USER_HOME=/cache/gradle -e WARPATH_SERVER=$SERVER \
  -e WARPATH_KEYSTORE=/ks/warpath-release.jks -e WARPATH_KEY_ALIAS=warpath -e WARPATH_KEYSTORE_PASSWORD="$(cat "$KS/keystore.pass")" \
  -v "$PWD/android-app:/project/android-app" -v "$PWD/desktop/package.json:/project/desktop/package.json:ro" -v "$KS:/ks:ro" -v ~/.cache/warpath-android:/cache \
  -w /project/android-app eclipse-temurin:17-jdk bash -lc './gradlew :app:testDebugUnitTest :app:assembleRelease --no-daemon -q' >/tmp/rel-apk.log 2>&1
cp android-app/app/build/outputs/apk/release/app-release.apk "$OUT/WARPATH-$VERSION.apk"

# 5) Comprobaciones finales sobre los archivos reales
docker run --rm -u "$(id -u):$(id -g)" -v ~/.cache/warpath-android:/cache -v "$PWD/$OUT:/o:ro" -v "$KS:/ks:ro" eclipse-temurin:17-jdk bash -lc '
B=$(ls -d /cache/sdk/build-tools/* | sort -V | tail -1)
want=$(keytool -list -keystore /ks/warpath-release.jks -storepass "$(cat /ks/keystore.pass)" 2>/dev/null | grep "SHA-256" | sed "s/.*: //;s/://g" | tr A-F a-f)
got=$($B/apksigner verify --print-certs /o/WARPATH-'"$VERSION"'.apk | grep "certificate SHA-256" | sed "s/.*: //")
[ "$want" = "$got" ] || { echo "FIRMA DISTINTA: el APK no se podrá actualizar sobre las versiones anteriores"; exit 1; }
$B/aapt2 dump badging /o/WARPATH-'"$VERSION"'.apk | grep -oE "versionCode=.[0-9]+.|versionName=.[0-9.]+." | tr "\n" " "; echo "· firma = la clave estable"'
( cd "$OUT" && sha256sum * > SHA256SUMS && cat SHA256SUMS )
echo "Listo: $OUT. Publica los TRES archivos con: gh release create v$VERSION $OUT/* --prerelease"
