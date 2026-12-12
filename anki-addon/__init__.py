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
                text=True,
                timeout=3,
                creationflags=subprocess.CREATE_NO_WINDOW
            )
            return GUI_EXE_NAME.lower() in result.stdout.lower()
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
        exe_path = os.path.join(self.addon_path, GUI_EXE_NAME)
        if not os.path.exists(exe_path):
            showInfo(f"Error: No se encontró el ejecutable '{GUI_EXE_NAME}'.")
            return
        try:
            tooltip(f"Abriendo Backend...")

            # --- INICIO DEL CAMBIO: OBTENER Y PASAR GEOMETRÍA DE ANKI ---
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
                subprocess.Popen(args, creationflags=subprocess.DETACHED_PROCESS, close_fds=True)
            else:
                subprocess.Popen(args)
            # --- FIN DEL CAMBIO ---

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



# ===================================================================
# ========== INICIO DE LA NUEVA SECCIÓN: ENRIQUECEDOR DE IA ==========
# ===================================================================

# Importamos los componentes necesarios de Anki y de nuestros nuevos módulos
from aqt.browser import Browser
from aqt import gui_hooks

# Importamos el diálogo de la GUI y la lógica que creamos
try:
    from .gui_enricher import EnricherDialog
except ImportError as e:
    # Esto ayuda a depurar si un archivo falta
    print(f"Jelly2Anki Add-on: No se pudo importar el módulo de la GUI. Error: {e}")


def on_enricher_button_clicked(browser: Browser):
    """
    Esta función se ejecuta cuando el usuario hace clic en el botón del menú.
    """
    # Obtener los IDs de las tarjetas seleccionadas en el Explorador
    selected_notes = browser.selected_notes()
    if not selected_notes:
        tooltip("Por favor, seleccione al menos una tarjeta.")
        return

    # Crear y mostrar nuestro diálogo personalizado
    dialog = EnricherDialog(browser, selected_notes)
    dialog.exec() # .exec_() lo hace modal, bloqueando Anki hasta que se cierra

    # Opcional: Refrescar la vista del navegador para mostrar los cambios inmediatamente
    # Puede ser lento si se modificaron muchas notas, pero es útil.
    if dialog.result() == 1: # Si el diálogo se cerró con "Aceptar" o éxito
        browser.search()


def setup_browser_menu_for_enricher(browser: Browser):
    """
    Esta función añade una acción al menú contextual (clic derecho)
    y un menú desplegable en la barra de menús del explorador.
    """
    if hasattr(browser, "_jellyfin_enricher_action"):
        return

    # 1. Crear la acción (el "qué hacer")
    action = QAction("Enriquecer Tarjetas con IA...", browser)
    action.setShortcut("Ctrl+I")
    qconnect(action.triggered, lambda: on_enricher_button_clicked(browser))

    # 2. Añadir la acción al menú contextual (clic derecho)
    # Esto siempre es seguro y funciona
    if browser.form.menu_Cards:
        browser.form.menu_Cards.addSeparator()
        browser.form.menu_Cards.addAction(action)

    # 3. Añadir un nuevo menú "Jelly2Anki" en la barra de menús del Explorador
    # Este es el método más compatible
    if not hasattr(browser, "_jellyfin_browser_menu"):
        jellyfin_browser_menu = QMenu("Jelly2Anki", browser)
        browser.form.menubar.addMenu(jellyfin_browser_menu)
        browser._jellyfin_browser_menu = jellyfin_browser_menu

    # Añadimos nuestra acción a ese nuevo menú
    browser._jellyfin_browser_menu.addAction(action)

    # 4. Guardar una referencia para no volver a añadirlo
    browser._jellyfin_enricher_action = action

# Usamos el hook que se dispara DESPUÉS de que la toolbar está lista
gui_hooks.browser_menus_did_init.append(setup_browser_menu_for_enricher)

# ===================================================================
# ========== INICIO DE LA SECCIÓN: GESTOR DE MICROSERVICIOS IA ==========
# ===================================================================

import subprocess

# Variable global para mantener los procesos de los microservicios
microservice_processes = []

def start_ia_microservices():
    """
    Inicia los microservicios de IA y de imágenes si no están corriendo.
    """
    global microservice_processes
    addon_dir = os.path.dirname(__file__)
    # Los microservicios se ejecutan dentro del Backend para compartir su entorno empaquetado.
    services_to_run = {}

    python_executable = sys.executable

    for name, script_path in services_to_run.items():
        if os.path.exists(script_path):
            try:
                # --- INICIO DE LA MEJORA DE LOGGING ---
                # Redirigimos la salida de error a un archivo para poder depurar
                log_file_path = os.path.join(addon_dir, f"{name.replace(' ', '_').lower()}_log.txt")
                log_file = open(log_file_path, 'w')

                creation_flags = 0
                if sys.platform == "win32":
                    creation_flags = subprocess.CREATE_NO_WINDOW

                process = subprocess.Popen(
                    [python_executable, "-u", script_path], # -u es para que la salida no tenga buffer
                    creationflags=creation_flags,
                    stdout=log_file,
                    stderr=log_file
                )
                microservice_processes.append(process)
                print(f"Jelly2Anki Add-on: Iniciado {name} con PID {process.pid}. Log en {log_file_path}")
                # --- FIN DE LA MEJORA DE LOGGING ---
            except Exception as e:
                print(f"Jelly2Anki Add-on: FALLÓ AL INICIAR {name}. Error: {e}")
        else:
            print(f"Jelly2Anki Add-on: No se encontró el script para {name} en {script_path}")

def stop_ia_microservices():
    """
    Detiene todos los microservicios iniciados cuando Anki se cierra.
    """
    global microservice_processes
    for process in microservice_processes:
        print(f"Jelly2Anki Add-on: Deteniendo microservicio con PID {process.pid}")
        process.terminate() # Envía una señal para terminar
    # Esperar un poco a que terminen limpiamente
    for process in microservice_processes:
        try:
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            process.kill() # Forzar si no termina

# Iniciar los servicios cuando Anki arranca

# Registrar la función de limpieza para que se ejecute cuando Anki se cierre
