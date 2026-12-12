# Jelly2Anki

Jelly2Anki añade herramientas para minar frases y clips de Jellyfin y convertirlos en tarjetas de Anki. El proyecto está en fase alpha; este repositorio contiene el código fuente de la extensión, el backend local y el addon de Anki.

> **Estado:** alpha experimental. El `.ankiaddon` actual se compiló y probó desde una extracción limpia: abre la ventana, inicia el backend, responde en `/api/health` y cierra Node al salir. También pasaron la auditoría de npm y las pruebas locales. Aún falta probar la instalación y el flujo completo en una máquina limpia con Anki y Jellyfin; consulta [PUBLICATION_CHECKLIST.md](PUBLICATION_CHECKLIST.md) antes de publicar. El release público `v1.0.0-beta` es antiguo y no corresponde a este código.

## Componentes

- `extension/`: extensión MV3 para navegadores Chromium.
- `backend/`: servidor Node.js, microservicios Python y compilación del ejecutable. El servidor escucha solo en `127.0.0.1:3000`.
- `anki-addon/`: código fuente y metadatos del addon de Anki.

La app Android no forma parte de este repositorio de alpha.

## Requisitos conocidos

- Anki de escritorio y AnkiConnect.
- Jellyfin en navegador Chromium.
- Node.js 20 o posterior en `PATH` y FFmpeg en `PATH`.
- Para compilar desde el código: Python 3.11, Node.js 20 o posterior y Windows PowerShell.
- Para enriquecer tarjetas con IA, una clave Gemini propia. La búsqueda de imágenes requiere opcionalmente `SERPER_API_KEY` como variable de entorno.
- La configuración de las rutas de medios y del perfil de Anki se realiza localmente; no publiques `user_config.json`, bases de datos ni claves.

El backend usa las listas públicas de vocabulario incluidas en `backend/database/user_files`.

## Instalación Alpha

Cuando se publique un nuevo release, descarga `jelly2anki.ankiaddon` y `jelly2anki-extension.zip` desde sus archivos adjuntos. No reutilices los adjuntos del release `v1.0.0-beta`.

1. Instala AnkiConnect y FFmpeg. Instala el tipo de nota que Jelly2Anki requiere y confirma sus nombres de campo.
2. Instala el archivo `.ankiaddon` desde Anki y reinicia Anki.
3. Descomprime la extensión en una carpeta permanente. En `chrome://extensions`, activa el modo desarrollador y carga esa carpeta como extensión sin empaquetar.
4. En Anki, abre `Herramientas > Jelly2Anki > Abrir Backend` y espera a que indique que está en ejecución.
5. Abre Jellyfin en Chrome, Edge o Brave; desde la configuración de Jelly2Anki define tus rutas locales de medios y perfil.

Para quitarla, desinstala el addon desde Anki, elimina la extensión desde `chrome://extensions` y, si deseas borrar también el progreso/configuración, elimina `%APPDATA%\\JellyfinMiner` después de cerrar el Backend.

El addon se ejecuta en Windows. No instales directamente `anki-addon/`: el build empaqueta el ejecutable del Backend con las dependencias Python.

## Compilar

Desde PowerShell, en la raíz del repositorio:

```powershell
.\build-release.ps1 -PythonExecutable "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
```

El script instala las dependencias bloqueadas, ejecuta auditoría y pruebas, compila el Backend y genera los dos paquetes dentro de `artifacts/`. Para ejecutar solo las pruebas, usa `npm ci` y `npm test` dentro de `backend`, y después `python -m unittest discover -s tests` allí.

## Privacidad y seguridad

El backend trabaja con Jellyfin, AnkiConnect y archivos locales. No lo expongas a la red: mantenlo ligado a `127.0.0.1`. La configuración local y el progreso de palabras pueden contener rutas o datos del usuario.

La extensión envía las peticiones al service worker, que solo admite solicitudes iniciadas desde páginas Jellyfin y al origen exacto `http://127.0.0.1:3000`; el backend no habilita CORS. No se debe interpretar esto como una auditoría de seguridad completa.

Las funciones opcionales requieren claves propias del usuario. No añadas claves al repositorio; Gemini se configura en el addon y Serper se lee de `SERPER_API_KEY`.

## Reportar problemas

Incluye versión de Anki, navegador, sistema operativo, versión de Jellyfin y pasos para reproducir. Elimina rutas personales, claves, logs con datos privados y contenido de medios antes de adjuntar diagnósticos.

Jelly2Anki es software experimental y se proporciona sin garantía. Consulta [LICENSE](LICENSE).
