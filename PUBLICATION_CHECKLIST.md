# Checklist de publicación alpha

## Verificado localmente

- [x] El código actual de la extensión, el backend y el addon de Anki está separado de la app Android.
- [x] Las claves detectadas se retiraron del árbol de fuentes; las claves opcionales se leen de la configuración local o del entorno.
- [x] El backend Node escucha solo en `127.0.0.1:3000`; FFmpeg/FFprobe se invocan con argumentos, no mediante shell.
- [x] `npm audit --omit=dev` no reportó vulnerabilidades; `npm test` pasó 4/4 y Python pasó 3/3 pruebas.
- [x] El build de Windows generó `jelly2anki.ankiaddon` y `jelly2anki-extension.zip`.
- [x] El `.ankiaddon` extraído tiene el manifiesto en la raíz y contiene el ejecutable y sus recursos.
- [x] Smoke test del addon extraído: GUI Tcl/Tk inicia, los microservicios y Node arrancan, `/api/health` responde `ok` y el cierre libera el puerto 3000.
- [x] Los paquetes compilados están en `artifacts/`, ignorados por Git; no se subieron a GitHub.
- [x] El permiso de redistribución de las listas de vocabulario fue confirmado por el mantenedor.

## Pendiente antes de publicar

- [ ] Revocar y reemplazar en las consolas de Google y Serper las claves que estuvieron expuestas. Quitarlas del árbol actual no invalida las copias previas ni el historial.
- [ ] Confirmar atribución y licencia de los iconos y demás recursos de terceros.
- [ ] Instalar en una máquina Windows limpia con Anki, AnkiConnect, Jellyfin, Node.js y FFmpeg; probar el flujo real de minado y creación de tarjetas.
- [ ] Probar actualización desde el beta anterior y respaldar los datos locales antes de validar migraciones.
- [ ] Revisar los assets del release público `v1.0.0-beta`; reemplazar o retirar los paquetes antiguos. No reutilizarlos para esta versión.
- [ ] Elegir versión/tag y redactar notas que describan límites conocidos de la alpha.

No se han realizado commits, push ni cambios en GitHub. No reemplazar el release público hasta completar los puntos de seguridad, atribución y prueba de instalación.
