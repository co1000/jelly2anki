<p align="center">
  <img src="https://raw.githubusercontent.com/rebec0/static-assets/main/icono_addon.png" alt="Logo de Jelly2Anki" width="150">
</p>

# Jelly2Anki

Jelly2Anki ayuda a convertir frases y clips de videos de Jellyfin en tarjetas de Anki. La extensión muestra subtítulos interactivos para seleccionar palabras y crear tarjetas sin salir del reproductor.

**Estado:** versión alpha para Windows. Algunas funciones pueden tener errores. Haz una copia de seguridad de tu colección de Anki antes de probarla.

## Requisitos

- Anki de escritorio con AnkiConnect instalado.
- Jellyfin abierto en Chrome, Edge o Brave.
- Windows de 64 bits. Node.js y FFmpeg se incluyen en el addon; no necesitas instalarlos ni modificar `PATH`.

La extensión permite configurar las rutas locales de medios y el perfil de Anki. El backend se ejecuta en el equipo y escucha únicamente en `127.0.0.1:3000`.

## Instalación

Descarga `jelly2anki.ankiaddon`, `jelly2anki-extension.zip` y `Jelly2Anki.Tipo.de.Nota.apkg` desde [la versión de prueba alpha 3](https://github.com/co1000/jelly2anki/releases/tag/v2.2.1-alpha.3).

1. Instala AnkiConnect.
2. En Anki, importa `Jelly2Anki.Tipo.de.Nota.apkg` desde **Archivo > Importar**. Incluye el tipo de nota `Jelly2Anki v1`, tarjetas de ejemplo y la descripción del mazo.
3. En Anki, instala el archivo `.ankiaddon` y reinicia Anki.
4. Descomprime la extensión en una carpeta permanente. Abre `chrome://extensions`, activa el modo desarrollador y selecciona **Cargar descomprimida**. En Edge o Brave, usa la página de extensiones equivalente.
5. En Anki, abre **Herramientas > Jelly2Anki > Abrir Backend**. La primera vez se descargará e instalará el backend con una barra de progreso; necesitas conexión a Internet. Después se abrirá directamente.
6. Abre Jellyfin en el navegador y configura Jelly2Anki desde la extensión.

Para desinstalar Jelly2Anki, elimina el addon desde Anki y la extensión desde la página de extensiones del navegador. Para borrar también la configuración y el progreso local, cierra el Backend y elimina `%APPDATA%\JellyfinMiner`.

## Compilar desde el código

Se necesita Windows PowerShell, Python 3.11 y Node.js 20 o posterior para compilar. El script descarga los runtimes privados con verificación SHA256. Desde la raíz del repositorio, ejecuta:

```powershell
.\build-release.ps1 -PythonExecutable "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
```

Para ejecutar las pruebas, usa `npm ci` y `npm test` dentro de `backend`, y luego `python -m unittest discover -s tests` en esa misma carpeta.

## Privacidad

La configuración, las rutas y el progreso se guardan localmente. No expongas el backend a Internet ni compartas archivos de configuración, claves, registros con datos personales o contenido de tus videos.

## Ayuda

Al reportar un problema, incluye las versiones de Anki, Jellyfin, el navegador y Windows, además de los pasos para reproducirlo. Elimina datos personales y claves de cualquier registro adjunto.

Jelly2Anki es software experimental y se proporciona sin garantía. Consulta la [licencia](LICENSE).
