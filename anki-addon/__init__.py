# __init__.py for Anki Add-on (v10 - Global Shortcut)

import os
import sys
import subprocess
import zipfile
import json
from datetime import datetime

# Añadir la ruta del add-on para las librerías empaquetadas.
addon_path = os.path.dirname(__file__)
if addon_path not in sys.path:
    sys.path.insert(0, addon_path)

import urllib.error
import urllib.request
from aqt import mw
from aqt.qt import QAction, QIcon, QMenu
from aqt.utils import showInfo, tooltip, qconnect, askUser, QFileDialog
from .backend_installer import BackendInstallDialog, installed_backend

# --- CONFIGURACIÓN ---
ADDON_NAME = "Jelly2Anki"
GUI_EXE_NAME = "JellyfinMinerGUI.exe"
ICON_FILE_NAME = "icono_addon.png"
ANKIMORPHS_DB_NAME = 'ankimorphs.db'

APP_DATA_FOLDER_NAME = "JellyfinMiner"
APP_DATA_PATH = os.path.join(os.getenv('APPDATA'), APP_DATA_FOLDER_NAME)
WORD_STATUS_DB_NAME = 'jfm_word_status.db'
USER_CONFIG_NAME = 'user_config.json'

class JellyfinMinerManager:
    def __init__(self):
        self.addon_path = os.path.dirname(__file__)
        self.main_menu = QMenu(f"&{ADDON_NAME}", mw)
        mw.form.menuTools.addMenu(self.main_menu)
        self.add_menu_actions()

    def is_gui_running(self):
        if sys.platform != "win32":
            try:
                with urllib.request.urlopen("http://127.0.0.1:3000/api/health", timeout=0.3):
                    return True
            except (OSError, urllib.error.URLError):
                return False

        try:
            result = subprocess.run(
                ["tasklist", "/FI", f"IMAGENAME eq {GUI_EXE_NAME}", "/FO", "CSV", "/NH"],
                capture_output=True,
                timeout=3,
                creationflags=subprocess.CREATE_NO_WINDOW
            )
            # tasklist uses the Windows console code page; the executable name is ASCII.
            return result.returncode == 0 and GUI_EXE_NAME.lower().encode('ascii') in (result.stdout or b'').lower()
        except (OSError, subprocess.SubprocessError):
            return False

    def get_config_from_appdata(self):
        config_path = os.path.join(APP_DATA_PATH, USER_CONFIG_NAME)
        if os.path.exists(config_path):
            try:
                with open(config_path, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except Exception as e:
                print(f"Error al leer el config desde AppData: {e}")
        return {}

    def launch_gui(self):
        if self.is_gui_running():
            tooltip(f"La aplicación Backend ya está abierta.")
            return
        exe_path = installed_backend()
        if not exe_path:
            dialog = BackendInstallDialog(mw, self.launch_gui)
            dialog.exec()
            return
        exe_path = str(exe_path)
        try:
            tooltip(f"Abriendo Backend...")

            anki_geometry = mw.geometry()
            # Creamos una lista de argumentos para el ejecutable
            args = [
                exe_path,
                f"--parent-x={anki_geometry.x()}",
                f"--parent-y={anki_geometry.y()}",
                f"--parent-width={anki_geometry.width()}",
                f"--parent-height={anki_geometry.height()}"
            ]

            if sys.platform == "win32":
                # The backend is a GUI executable; do not create a console window.
                subprocess.Popen(args, creationflags=subprocess.CREATE_NO_WINDOW, close_fds=True)
            else:
                subprocess.Popen(args)

        except Exception as e:
            showInfo(f"No se pudo iniciar el Backend: {e}")

    def export_profile(self):
        if self.is_gui_running():
            showInfo(f"Por favor, cierre el Backend antes de exportar.")
            return

        config = self.get_config_from_appdata()
        anki_profile_path = config.get("ankiProfilePath")

        if not anki_profile_path or not os.path.exists(anki_profile_path):
            showInfo("Error: La ruta al perfil de Anki no está configurada o no es válida. Por favor, configúrala primero desde la extensión en Jellyfin.")
            return

        ankimorphs_path = os.path.join(anki_profile_path, ANKIMORPHS_DB_NAME)
        if not os.path.exists(ankimorphs_path):
            showInfo(f"Error: No se encontró '{ANKIMORPHS_DB_NAME}' en la ruta del perfil de Anki.")
            return

        timestamp = datetime.now().strftime("%Y-%m-%d_%H%M")
        default_filename = f"JellyfinMiner_Perfil_{timestamp}.zip"
        save_path, _ = QFileDialog.getSaveFileName(mw, "Guardar Perfil", default_filename, "Archivos ZIP (*.zip)")
        if not save_path:
            return

        try:
            with zipfile.ZipFile(save_path, 'w', zipfile.ZIP_DEFLATED) as zf:
                zf.write(os.path.join(APP_DATA_PATH, WORD_STATUS_DB_NAME), arcname=WORD_STATUS_DB_NAME)
                zf.write(os.path.join(APP_DATA_PATH, USER_CONFIG_NAME), arcname=USER_CONFIG_NAME)
                zf.write(ankimorphs_path, arcname=ANKIMORPHS_DB_NAME)

            tooltip(f"✅ Perfil exportado con éxito.")
        except Exception as e:
            showInfo(f"Ocurrió un error al exportar el perfil: {e}")

    def import_profile(self):
        if self.is_gui_running():
            if not askUser(f"Para importar, el Backend de {ADDON_NAME} debe estar CERRADO.\n\n¿Seguro que está cerrado?"):
                return

        if not askUser("¡Atención! Esto reemplazará su progreso actual.\n\n¿Desea continuar?"):
            return

        file_path, _ = QFileDialog.getOpenFileName(mw, "Importar Perfil", "", "Archivos ZIP (*.zip)")
        if not file_path:
            return

        try:
            with zipfile.ZipFile(file_path, 'r') as zf:
                required_files = [WORD_STATUS_DB_NAME, USER_CONFIG_NAME, ANKIMORPHS_DB_NAME]
                if not all(item in zf.namelist() for item in required_files):
                    showInfo("Error: El archivo ZIP no es un perfil válido.")
                    return

                zf.extract(USER_CONFIG_NAME, path=APP_DATA_PATH)
                config = self.get_config_from_appdata()
                anki_profile_path = config.get("ankiProfilePath")
                if not anki_profile_path or not os.path.exists(anki_profile_path):
                    showInfo("Error: El perfil importado no contiene una ruta de Anki válida. Configure la ruta manualmente y vuelva a intentar la importación.")
                    return

                zf.extract(WORD_STATUS_DB_NAME, path=APP_DATA_PATH)
                zf.extract(ANKIMORPHS_DB_NAME, path=anki_profile_path)

            showInfo("¡Éxito! Perfil importado. Inicie el Backend para aplicar los cambios.")
        except Exception as e:
            showInfo(f"Ocurrió un error al importar el perfil: {e}")

    def add_menu_actions(self):
        icon_path = os.path.join(self.addon_path, ICON_FILE_NAME)
        if os.path.exists(icon_path):
            self.main_menu.setIcon(QIcon(icon_path))

        # Acción para abrir la GUI
        action_launch = QAction("Abrir Backend", mw)
        qconnect(action_launch.triggered, self.launch_gui)

        # --- AÑADIMOS EL ATAJO DE TECLADO ---
        action_launch.setShortcut("Ctrl+J")
        mw.addAction(action_launch)
        # --- FIN ---

        self.main_menu.addAction(action_launch)
        self.main_menu.addSeparator()

        # Acción para exportar
        action_export = QAction("Exportar Perfil...", mw)
        qconnect(action_export.triggered, self.export_profile)
        self.main_menu.addAction(action_export)

        # Acción para importar
        action_import = QAction("Importar Perfil...", mw)
        qconnect(action_import.triggered, self.import_profile)
        self.main_menu.addAction(action_import)

if not hasattr(mw, "jellyfin_miner_manager_instance"):
    mw.jellyfin_miner_manager_instance = JellyfinMinerManager()
