# backend/gui_launcher.py (v9 - Imports fijos)

import os
import sys
import tempfile


def get_runtime_base_path():
    if getattr(sys, "_MEIPASS", None):
        return sys._MEIPASS
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def configure_frozen_tcl_paths():
    runtime_path = get_runtime_base_path()
    for relative_path in (os.path.join("tcl", "tcl8.6"), os.path.join("share", "tcl8.6")):
        candidate = os.path.join(runtime_path, relative_path)
        if os.path.isfile(os.path.join(candidate, "init.tcl")):
            os.environ["TCL_LIBRARY"] = candidate
            break
    for relative_path in (os.path.join("tcl", "tk8.6"), os.path.join("share", "tk8.6")):
        candidate = os.path.join(runtime_path, relative_path)
        if os.path.isfile(os.path.join(candidate, "tk.tcl")):
            os.environ["TK_LIBRARY"] = candidate
            break


configure_frozen_tcl_paths()

import tkinter as tk
import threading
import subprocess
import queue
import time
import json
import argparse
import traceback

# --- CONFIGURACIÓN CENTRALIZADA ---
NODE_SERVER_SCRIPT = "server.js"


def resolve_node(base_path):
    if getattr(sys, "frozen", False):
        node = os.path.join(base_path, "runtime", "node", "node.exe")
        if not os.path.isfile(node):
            raise FileNotFoundError("Falta Node.js incluido en el addon. Reinstala Jelly2Anki.")
        return node
    return "node"
WINDOW_TITLE = "Jelly2Anki Backend"
WINDOW_SIZE = "760x620"
APP_DATA_FOLDER_NAME = "JellyfinMiner"

COLOR_BG = "#101010"
COLOR_CARD = "#202020"
COLOR_CARD_INNER = "#0c0c0c"
COLOR_BUTTON = "#303030"
COLOR_BUTTON_HOVER = "#3d3d3d"
COLOR_TEXT = "#f5f5f5"
COLOR_LABEL = "#d2d2d2"
COLOR_BUTTON_TEXT = "#e4e4e4"
COLOR_MUTED = "#a8a8a8"
COLOR_SECTION = "#e8e6e3"
COLOR_SUCCESS = "#5da9df"
COLOR_WARNING = "#a8a8a8"

PAGE_LEFT_PAD = 34
PAGE_RIGHT_PAD = 16
PAGE_TOP_PAD = 26
PAGE_BOTTOM_PAD = 24
SCROLLBAR_WIDTH = 8
SCROLL_THUMB = "#575757"
SCROLL_THUMB_HOVER = "#747474"

FONT_LABEL = ("Noto Sans", 12, "bold")
FONT_VALUE = ("Noto Sans", 12)
FONT_SECTION = ("Noto Sans SemiBold", 14)
FONT_BUTTON = ("Noto Sans", 12, "bold")
FONT_LOG = ("Cascadia Mono", 10)

def setup_appdata_dir():
    roaming_path = os.getenv('APPDATA') or os.path.join(os.path.expanduser("~"), "AppData", "Roaming")
    app_data_path = os.path.join(roaming_path, APP_DATA_FOLDER_NAME)
    if not os.path.exists(app_data_path):
        os.makedirs(app_data_path)
    return app_data_path

def read_extension_version(base_path):
    manifest_paths = (
        os.path.join(base_path, "extension", "manifest.json"),
        os.path.abspath(os.path.join(base_path, "..", "extension", "manifest.json"))
    )
    for manifest_path in manifest_paths:
        try:
            with open(manifest_path, "r", encoding="utf-8") as manifest_file:
                manifest = json.load(manifest_file)
            return manifest.get("version", "No detectada")
        except (OSError, ValueError):
            continue
    return "No detectada"

def enable_dark_title_bar(window):
    if sys.platform != "win32":
        return
    try:
        import ctypes

        window.update_idletasks()
        hwnd = ctypes.windll.user32.GetParent(window.winfo_id()) or window.winfo_id()
        enabled = ctypes.c_int(1)
        for attribute in (20, 19):
            result = ctypes.windll.dwmapi.DwmSetWindowAttribute(
                hwnd,
                attribute,
                ctypes.byref(enabled),
                ctypes.sizeof(enabled)
            )
            if result == 0:
                break
    except Exception:
        pass

def center_window(window, parent_geo):
    """Centra la ventana en base a la geometría del padre."""
    # CustomTkinter usa strings "WxH" para el tamaño, así que lo extraemos
    window_width, window_height = map(int, WINDOW_SIZE.split('x'))

    # Calculamos la nueva posición
    new_x = parent_geo['x'] + (parent_geo['width'] - window_width) // 2
    new_y = parent_geo['y'] + (parent_geo['height'] - window_height) // 2

    # Movemos la ventana usando la geometría de Tk.
    window.geometry(f"+{new_x}+{new_y}")

class App(tk.Tk):
    def __init__(self, smoke_test=False):
        super().__init__()
        self.withdraw()
        self.configure(bg=COLOR_BG)

        try:
            base_path = get_runtime_base_path()
            icon_path = os.path.join(base_path, 'icono_app.ico')
            if os.path.exists(icon_path):
                self.wm_iconbitmap(icon_path)
        except Exception as e:
            print(f"No se pudo cargar el icono de la ventana: {e}")

        if smoke_test:
            self.app_data_path = tempfile.mkdtemp(prefix="jelly2anki-smoke-appdata-")
            os.environ["APPDATA"] = self.app_data_path
        else:
            self.app_data_path = setup_appdata_dir()

        self.base_path = get_runtime_base_path()
        self.extension_version = read_extension_version(self.base_path)
        self.node_process = None
        self.backend_thread = None
        self.is_running = False
        self.log_queue = queue.Queue()
        self.smoke_log_path = None

        self.title(WINDOW_TITLE)
        self.geometry(WINDOW_SIZE)
        self.resizable(False, False)
        self.protocol("WM_DELETE_WINDOW", self.on_closing)
        self.configure(bg=COLOR_BG)
        enable_dark_title_bar(self)

        self.grid_rowconfigure(0, weight=1)
        self.grid_columnconfigure(0, weight=1)
        self.build_interface()
        self.set_backend_state("Detenido", COLOR_MUTED, "Backend detenido")
        self.after(100, self.process_log_queue)

    def build_interface(self):
        self.canvas = tk.Canvas(
            self,
            bg=COLOR_BG,
            bd=0,
            highlightthickness=0,
            yscrollincrement=24
        )
        self.canvas.grid(row=0, column=0, sticky="nsew")

        self.page_scrollbar = tk.Canvas(
            self,
            width=SCROLLBAR_WIDTH,
            bg=COLOR_BG,
            bd=0,
            highlightthickness=0
        )
        self.page_scrollbar.grid(row=0, column=1, sticky="ns")
        self.page_scrollbar.bind("<Button-1>", lambda event: self.scroll_page_to(event.y))
        self.page_scrollbar.bind("<B1-Motion>", lambda event: self.scroll_page_to(event.y))
        self.canvas.configure(yscrollcommand=self.update_page_scrollbar)

        self.main_frame = tk.Frame(self.canvas, bg=COLOR_BG, bd=0, highlightthickness=0)
        self.canvas_window = self.canvas.create_window((PAGE_LEFT_PAD, PAGE_TOP_PAD), window=self.main_frame, anchor="nw")
        self.main_frame.grid_columnconfigure(0, weight=1)
        self.main_frame.bind("<Configure>", self.update_scroll_region)
        self.canvas.bind("<Configure>", self.update_canvas_width)
        self.canvas.bind_all("<MouseWheel>", self.on_page_mousewheel)
        self.after_idle(lambda: self.canvas.yview_moveto(0))

        self.create_section_header(self.main_frame, "Backend", 0)
        backend_card = tk.Frame(self.main_frame, bg=COLOR_CARD, bd=0, highlightthickness=0)
        backend_card.grid(row=1, column=0, sticky="ew", pady=(10, 14))
        backend_card.grid_columnconfigure(1, weight=1)

        self.create_info_row(backend_card, 0, "Backend version", self.extension_version, is_first=True)
        self.create_info_row(backend_card, 1, "Extension version", self.extension_version)
        self.status_value_label = self.create_info_row(backend_card, 2, "Estado", "Detenido", is_last=True)

        action_frame = tk.Frame(self.main_frame, bg=COLOR_BG, bd=0, highlightthickness=0)
        action_frame.grid(row=2, column=0, sticky="ew", pady=(0, 28))

        self.start_button = self.create_action_button(
            action_frame,
            "Encender",
            108,
            self.start_servers
        )
        self.start_button.grid(row=0, column=0, padx=(0, 12), sticky="w")

        self.stop_button = self.create_action_button(
            action_frame,
            "Apagar",
            96,
            self.stop_servers,
            state="disabled"
        )
        self.stop_button.grid(row=0, column=1, sticky="w")

        self.create_section_header(self.main_frame, "Actividad", 3)
        activity_card = tk.Frame(self.main_frame, bg=COLOR_CARD, bd=0, highlightthickness=0)
        activity_card.grid(row=4, column=0, sticky="ew", pady=(10, 0))
        activity_card.grid_columnconfigure(0, weight=1)

        activity_text_frame = tk.Frame(activity_card, bg=COLOR_CARD, bd=0, highlightthickness=0)
        activity_text_frame.grid(row=0, column=0, sticky="ew", padx=16, pady=(14, 10))
        activity_text_frame.grid_columnconfigure(0, weight=1)

        self.activity_status_label = tk.Label(
            activity_text_frame,
            text="Backend detenido",
            anchor="w",
            font=FONT_VALUE,
            fg=COLOR_TEXT,
            bg=COLOR_CARD
        )
        self.activity_status_label.grid(row=0, column=0, sticky="ew")

        log_frame = tk.Frame(activity_card, bg=COLOR_CARD_INNER, bd=0, highlightthickness=0, height=260)
        log_frame.grid(row=1, column=0, padx=16, pady=(0, 16), sticky="ew")
        log_frame.grid_columnconfigure(0, weight=1)
        log_frame.grid_rowconfigure(0, weight=1)
        log_frame.grid_propagate(False)

        self.log_textbox = tk.Text(
            log_frame,
            state="disabled",
            font=FONT_LOG,
            bg=COLOR_CARD_INNER,
            fg="#e6e6e6",
            insertbackground="#e6e6e6",
            bd=0,
            relief="flat",
            highlightthickness=0,
            wrap="word"
        )
        self.log_textbox.grid(row=0, column=0, sticky="nsew")

        self.log_scrollbar = tk.Canvas(
            log_frame,
            width=SCROLLBAR_WIDTH,
            bg=COLOR_CARD_INNER,
            bd=0,
            highlightthickness=0
        )
        self.log_scrollbar.grid(row=0, column=1, sticky="ns")
        self.log_scrollbar.bind("<Button-1>", lambda event: self.scroll_log_to(event.y))
        self.log_scrollbar.bind("<B1-Motion>", lambda event: self.scroll_log_to(event.y))
        self.log_textbox.configure(yscrollcommand=self.update_log_scrollbar)
        self.log_textbox.bind("<MouseWheel>", self.on_log_mousewheel)

    def create_section_header(self, parent, title, row):
        header = tk.Frame(parent, bg=COLOR_BG, bd=0, highlightthickness=0)
        header.grid(row=row, column=0, sticky="ew")
        header.grid_columnconfigure(0, weight=1)

        tk.Label(
            header,
            text=title,
            anchor="w",
            font=FONT_SECTION,
            fg=COLOR_SECTION,
            bg=COLOR_BG
        ).grid(row=0, column=0, sticky="ew")

    def create_info_row(self, parent, row, label, value, is_first=False, is_last=False):
        parent.grid_columnconfigure(1, weight=1)
        top_pad = 16 if is_first else 5
        bottom_pad = 16 if is_last else 5

        tk.Label(
            parent,
            text=label,
            anchor="w",
            font=FONT_LABEL,
            fg=COLOR_LABEL,
            bg=COLOR_CARD
        ).grid(row=row, column=0, sticky="nw", padx=(18, 14), pady=(top_pad, bottom_pad))

        value_label = tk.Label(
            parent,
            text=value,
            anchor="w",
            justify="left",
            font=FONT_VALUE,
            fg=COLOR_MUTED,
            bg=COLOR_CARD,
            wraplength=420
        )
        value_label.grid(row=row, column=1, sticky="w", padx=(18, 18), pady=(top_pad, bottom_pad))
        return value_label

    def create_action_button(self, parent, text, width, command, state="normal"):
        button = tk.Canvas(
            parent,
            width=width,
            height=47,
            bg=COLOR_BG,
            bd=0,
            highlightthickness=0,
            cursor="hand2"
        )

        button.button_state = state
        button.button_command = command
        button.button_bg_item = self.create_rounded_rect(button, 0, 0, width, 47, 11, COLOR_BUTTON)
        button.button_text_item = button.create_text(
            width / 2,
            23.5,
            text=text,
            font=FONT_BUTTON,
            fill=COLOR_BUTTON_TEXT if state != "disabled" else "#8c8c8c"
        )
        button.bind("<Enter>", lambda event: self.set_button_hover(button, True))
        button.bind("<Leave>", lambda event: self.set_button_hover(button, False))
        button.bind("<Button-1>", lambda event: self.run_action_button(button))
        return button

    def create_rounded_rect(self, canvas, x1, y1, x2, y2, radius, color):
        points = [
            x1 + radius, y1,
            x2 - radius, y1,
            x2, y1,
            x2, y1 + radius,
            x2, y2 - radius,
            x2, y2,
            x2 - radius, y2,
            x1 + radius, y2,
            x1, y2,
            x1, y2 - radius,
            x1, y1 + radius,
            x1, y1
        ]
        return canvas.create_polygon(points, smooth=True, fill=color, outline=color)

    def set_button_hover(self, button, is_hovered):
        if button.button_state == "disabled":
            return
        color = COLOR_BUTTON_HOVER if is_hovered else COLOR_BUTTON
        button.itemconfigure(button.button_bg_item, fill=color, outline=color)

    def run_action_button(self, button):
        if button.button_state != "disabled":
            button.button_command()

    def set_action_button_state(self, button, state):
        button.button_state = state
        button.configure(cursor="hand2" if state != "disabled" else "")
        button.itemconfigure(button.button_bg_item, fill=COLOR_BUTTON, outline=COLOR_BUTTON)
        button.itemconfigure(button.button_text_item, fill=COLOR_BUTTON_TEXT if state != "disabled" else "#8c8c8c")

    def repair_log_text(self, message):
        replacements = {
            "Ã¡": "á", "Ã©": "é", "Ã­": "í", "Ã³": "ó", "Ãº": "ú",
            "Ã�": "Í", "Ã±": "ñ", "Ã‘": "Ñ", "Â¿": "¿", "Â¡": "¡",
            "âœ…": "✓", "âœ”": "✓", "âš ": "⚠ ", "â€”": "-",
            "ðŸš€": "🚀", "ðŸ“š": "📚", "â€¦": "...",
        }
        for broken, fixed in replacements.items():
            message = message.replace(broken, fixed)
        try:
            if any(marker in message for marker in ("Ã", "Â", "â", "ðŸ")):
                message = message.encode("cp1252", errors="ignore").decode("utf-8", errors="ignore")
        except Exception:
            pass
        return message

    def set_backend_state(self, status_text, status_color, activity_text):
        self.status_value_label.configure(text=status_text, fg=status_color)
        self.activity_status_label.configure(text=activity_text, fg=COLOR_TEXT)

    def update_scroll_region(self, event=None):
        bbox = self.canvas.bbox("all")
        if bbox:
            self.canvas.configure(scrollregion=(0, 0, bbox[2] + PAGE_RIGHT_PAD, bbox[3] + PAGE_BOTTOM_PAD))
            first, last = self.canvas.yview()
            self.update_page_scrollbar(first, last)

    def update_canvas_width(self, event):
        content_width = max(event.width - PAGE_LEFT_PAD - PAGE_RIGHT_PAD, 320)
        self.canvas.itemconfigure(self.canvas_window, width=content_width)
        first, last = self.canvas.yview()
        self.update_page_scrollbar(first, last)

    def draw_scroll_thumb(self, scrollbar, first, last, track_color):
        first = float(first)
        last = float(last)
        scrollbar.delete("thumb")
        scrollbar.configure(bg=track_color)

        if last - first >= 0.999:
            return

        height = max(scrollbar.winfo_height(), 1)
        thumb_top = max(int(height * first), 0)
        thumb_bottom = min(int(height * last), height)
        if thumb_bottom - thumb_top < 32:
            thumb_bottom = min(thumb_top + 32, height)
            thumb_top = max(thumb_bottom - 32, 0)

        thumb = self.create_rounded_rect(
            scrollbar,
            2,
            thumb_top,
            SCROLLBAR_WIDTH - 2,
            thumb_bottom,
            3,
            SCROLL_THUMB
        )
        scrollbar.addtag_withtag("thumb", thumb)

    def update_page_scrollbar(self, first, last):
        self.draw_scroll_thumb(self.page_scrollbar, first, last, COLOR_BG)

    def update_log_scrollbar(self, first, last):
        self.draw_scroll_thumb(self.log_scrollbar, first, last, COLOR_CARD_INNER)

    def scroll_page_to(self, y):
        height = max(self.page_scrollbar.winfo_height(), 1)
        self.canvas.yview_moveto(min(max(y / height, 0), 1))

    def scroll_log_to(self, y):
        height = max(self.log_scrollbar.winfo_height(), 1)
        self.log_textbox.yview_moveto(min(max(y / height, 0), 1))

    def on_page_mousewheel(self, event):
        self.canvas.yview_scroll(int(-1 * (event.delta / 120)), "units")

    def on_log_mousewheel(self, event):
        self.log_textbox.yview_scroll(int(-1 * (event.delta / 120)), "units")
        return "break"

    def run_backend_processes(self):
        node_script_path = os.path.join(self.base_path, NODE_SERVER_SCRIPT)
        try:
            import translator_service
            import scraper_service

            translator_thread = threading.Thread(target=translator_service.run_server, daemon=True)
            scraper_thread = threading.Thread(target=scraper_service.run_server, daemon=True)
            translator_thread.start()
            scraper_thread.start()
            self.log_queue.put("-> Microservicios Python iniciados.")
            time.sleep(1)

            self.log_queue.put(f"-> Directorio de datos permanente: {self.app_data_path}")
            self.log_queue.put(f"-> Iniciando Node.js server...")

            self.node_process = subprocess.Popen(
                [resolve_node(self.base_path), node_script_path],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding='utf-8',
                cwd=self.base_path,
                creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
            )

            def reader_thread_func(process, q):
                for line in iter(process.stdout.readline, ''): q.put(line)
                process.stdout.close()
            reader_queue = queue.Queue()
            reader = threading.Thread(target=reader_thread_func, args=(self.node_process, reader_queue), daemon=True)
            reader.start()
            while self.is_running:
                if self.node_process.poll() is not None:
                    self.log_queue.put("-> El proceso de Node.js terminó inesperadamente.")
                    break
                try:
                    line = reader_queue.get_nowait()
                    clean_line = line.strip()
                    self.log_queue.put(clean_line)
                    if "SERVIDOR FUSIONADO escuchando" in clean_line:
                        self.log_queue.put(("state", "En ejecución", COLOR_SUCCESS, "Backend en línea"))
                except queue.Empty: time.sleep(0.1)
        except Exception as e:
            self.log_queue.put(f"ERROR FATAL en el hilo de backend: {e}")
        finally:
            if self.node_process and self.node_process.poll() is None:
                self.log_queue.put("-> Terminando proceso Node.js...")
                self.node_process.terminate()
                try: self.node_process.wait(timeout=3)
                except subprocess.TimeoutExpired: self.node_process.kill()
            self.is_running = False
            self.node_process = None
            self.log_queue.put(("stopped",))
            self.log_queue.put("-> Servidores detenidos.")

    def log(self, message):
        message = self.repair_log_text(message)
        if self.smoke_log_path:
            with open(self.smoke_log_path, "a", encoding="utf-8") as smoke_log:
                smoke_log.write(message + "\n")
        self.log_textbox.configure(state="normal")
        self.log_textbox.insert("end", message + "\n")
        self.log_textbox.configure(state="disabled")
        self.log_textbox.see("end")
    def process_log_queue(self):
        try:
            while not self.log_queue.empty():
                message = self.log_queue.get_nowait()
                if isinstance(message, tuple) and message[0] == "state":
                    self.set_backend_state(message[1], message[2], message[3])
                elif isinstance(message, tuple) and message[0] == "stopped":
                    self.set_action_button_state(self.start_button, "normal")
                    self.set_action_button_state(self.stop_button, "disabled")
                    self.set_backend_state("Detenido", COLOR_MUTED, "Backend detenido")
                else:
                    self.log(message)
        except queue.Empty: pass
        finally: self.after(100, self.process_log_queue)
    def start_servers(self):
        self.is_running = True
        self.set_action_button_state(self.start_button, "disabled")
        self.set_action_button_state(self.stop_button, "normal")
        self.set_backend_state("Iniciando...", COLOR_WARNING, "Iniciando servicios")
        self.log_textbox.configure(state="normal"); self.log_textbox.delete("1.0", "end"); self.log_textbox.configure(state="disabled")
        self.backend_thread = threading.Thread(target=self.run_backend_processes, daemon=True); self.backend_thread.start()
    def stop_servers(self):
        if not self.is_running: return
        self.log("-> Solicitando detención de los servidores...")
        self.is_running = False
        self.set_action_button_state(self.stop_button, "disabled")
        self.set_backend_state("Deteniendo...", COLOR_WARNING, "Deteniendo servicios")
    def on_closing(self):
        if self.is_running:
            self.stop_servers()
            if self.backend_thread and self.backend_thread.is_alive(): self.backend_thread.join(timeout=2.0)
        self.destroy()

if __name__ == "__main__":
    # 1. Configurar el parseador de argumentos
    parser = argparse.ArgumentParser(description="Backend de Jelly2Anki.")
    parser.add_argument("--parent-x", type=int, help="Posición X de la ventana de Anki.")
    parser.add_argument("--parent-y", type=int, help="Posición Y de la ventana de Anki.")
    parser.add_argument("--parent-width", type=int, help="Ancho de la ventana de Anki.")
    parser.add_argument("--parent-height", type=int, help="Alto de la ventana de Anki.")
    parser.add_argument("--smoke-test", action="store_true", help=argparse.SUPPRESS)

    args = parser.parse_args()

    smoke_log_path = None
    if args.smoke_test:
        smoke_log_path = os.path.join(os.getenv("TEMP", "."), f"jelly2anki-smoke-{os.getpid()}.log")

    try:
        configure_frozen_tcl_paths()
        if smoke_log_path:
            with open(smoke_log_path, "w", encoding="utf-8") as smoke_log:
                import _tkinter

                smoke_log.write(f"TCL_LIBRARY={os.getenv('TCL_LIBRARY', '')}\n")
                smoke_log.write(f"TK_LIBRARY={os.getenv('TK_LIBRARY', '')}\n")
                smoke_log.write(f"TCL_INIT_EXISTS={os.path.isfile(os.path.join(os.getenv('TCL_LIBRARY', ''), 'init.tcl'))}\n")
                smoke_log.write(f"runtime_path={get_runtime_base_path()}\n")
                smoke_log.write(f"sys_executable={sys.executable}\n")
                smoke_log.write(f"sys_frozen={getattr(sys, 'frozen', False)}\n")
                smoke_log.write(f"tkinter_module={tk.__file__}\n")
                smoke_log.write(f"_tkinter_module={_tkinter.__file__}\n")
        app = App(smoke_test=args.smoke_test)
    except Exception:
        if smoke_log_path:
            with open(smoke_log_path, "a", encoding="utf-8") as smoke_log:
                smoke_log.write(traceback.format_exc())
        raise

    app.smoke_log_path = smoke_log_path

    if args.smoke_test:
        app.after(100, app.start_servers)
        app.after(30000, app.on_closing)

    # 3. Comprobar si se pasaron las coordenadas y centrar la ventana
    if all(arg is not None for arg in [args.parent_x, args.parent_y, args.parent_width, args.parent_height]):
        parent_geometry = {
            'x': args.parent_x,
            'y': args.parent_y,
            'width': args.parent_width,
            'height': args.parent_height
        }
        center_window(app, parent_geometry)
    # No es necesario un 'else' porque Tk ya ubica la ventana
    # en la pantalla por defecto si no se especifica una posición.

    # Show the window only after the dark interface and geometry are ready.
    app.update_idletasks()
    app.deiconify()
    app.mainloop()
