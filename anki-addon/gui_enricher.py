# gui_enricher.py (Versión final con ventanas centradas)
from aqt.qt import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QLineEdit, QPushButton,
    QTextEdit, QProgressBar, QTabWidget, QWidget, QFormLayout, QFrame, QSpacerItem, QSizePolicy,
    QApplication, QCheckBox, QGroupBox, QScrollArea, Qt, QDialogButtonBox,
    QIcon
)
import os
# Eliminamos showInfo y showWarning porque ya no se usan, y también restoreGeom/saveom
from aqt.utils import showInfo

# Justo después de las importaciones de aqt.utils
from .anki_integration import AnkiEnricher, TaskPayload

# --- NUEVA FUNCIÓN UTILITARIA PARA CENTRAR VENTANAS ---
def center_on_parent(child, parent):
    """Mueve la ventana 'child' al centro de la ventana 'parent'."""
    if not parent:
        # Si no hay padre, centrar en la pantalla principal
        screen_geo = QApplication.primaryScreen().geometry()
        child_geo = child.frameGeometry()
        child.move(
            (screen_geo.width() - child_geo.width()) // 2,
            (screen_geo.height() - child_geo.height()) // 2
        )
        return

    parent_pos = parent.pos()
    parent_geo = parent.frameGeometry()
    child_geo = child.frameGeometry()

    new_x = parent_pos.x() + (parent_geo.width() - child_geo.width()) // 2
    new_y = parent_pos.y() + (parent_geo.height() - child_geo.height()) // 2

    child.move(new_x, new_y)
# --- FIN DE LA NUEVA FUNCIÓN ---


# --- VENTANA DE PROGRESO ---
class ProgressDialog(QDialog):
    def __init__(self, parent):
        super().__init__(parent)
        self.setWindowTitle("Generando Contenido...")
        self.setMinimumSize(450, 400) # Un poco más ancha para los logs
        self.setModal(True)

        layout = QVBoxLayout(self)
        self.log_area = QTextEdit()
        self.log_area.setReadOnly(True)
        self.progress_bar = QProgressBar()
        self.progress_bar.setTextVisible(True)

        self.button_box = QDialogButtonBox(QDialogButtonBox.StandardButton.Ok)
        self.button_box.accepted.connect(self.accept)
        self.button_box.setVisible(False)

        layout.addWidget(QLabel("Progreso:"))
        layout.addWidget(self.log_area, 1)
        layout.addWidget(self.progress_bar)
        layout.addWidget(self.button_box)

    def log(self, message):
        self.log_area.append(message)
        QApplication.processEvents()

    def update_progress(self, current, total):
        self.progress_bar.setMaximum(total)
        self.progress_bar.setValue(current)
        self.progress_bar.setFormat(f"{current} / {total}")

    def on_finished(self, success, message):
        self.button_box.setVisible(True)
        if success:
            self.setWindowTitle("Proceso Completado")
            self.log(f"\nÉXITO: {message}")
        else:
            self.setWindowTitle("Error")
            self.log(f"\nERROR: {message}")

# --- VENTANA PRINCIPAL REDISEÑADA ---
class EnricherDialog(QDialog):
    DEFAULT_PROMPTS = {
        "definition_instruction": "Up to 3 relevant English synonyms, comma-separated. No labels.",
        "notes_instruction": "Simple Spanish definition and usage notes, using bold and italics for emphasis where appropriate. The output should be rich text, not plain text or raw HTML.",
        "example_sentence_instruction": "A new, different example sentence in English, keeping it natural and clear.",
        "example_translation_instruction": "The Spanish translation of the sentence.",
        "image_query_template": "{word}, simple vector illustration"
    }

    def __init__(self, browser, note_ids):
        # --- CAMBIO: El padre ahora es la ventana del explorador ---
        super().__init__(browser)
        self.browser = browser
        self.note_ids = note_ids
        self.enricher = AnkiEnricher(note_ids)
        self.enricher.mw = self.browser.mw

        self.setWindowTitle(f"Enriquecedor IA para {len(note_ids)} tarjetas")
        self.setFixedSize(850, 400)

        # --- CAMBIO: Eliminamos restoreGeom y saveGeom ---
        # Ya no guardaremos ni restauraremos la geometría.

        addon_dir = os.path.dirname(__file__)
        icon_path = os.path.join(addon_dir, "icons", "icono_ia.png")
        if os.path.exists(icon_path):
            self.setWindowIcon(QIcon(icon_path))

        self.config = self.enricher.get_config()

        main_layout = QVBoxLayout(self)
        tabs = QTabWidget()
        main_layout.addWidget(tabs)

        # Pestañas (sin cambios en su contenido)
        generate_tab = QWidget()
        generate_layout = QHBoxLayout(generate_tab)
        tasks_group = QGroupBox("1. Seleccionar Campos a Rellenar")
        tasks_layout = QVBoxLayout(tasks_group)
        self.tasks_checkboxes = {
            "Definiciones": QCheckBox("Definiciones (Sinónimos)"), "Notas": QCheckBox("Notas"),
            "FraseEjemplo": QCheckBox("Frase de Ejemplo (Inglés)"), "TraduccionEjemplo": QCheckBox("Traducción del Ejemplo (Español)"),
            "NotaImagen": QCheckBox("Imagen (Google Images)")
        }
        for checkbox in self.tasks_checkboxes.values():
            checkbox.setChecked(True); tasks_layout.addWidget(checkbox)
        tasks_layout.addStretch()
        self.tasks_checkboxes["FraseEjemplo"].stateChanged.connect(lambda state: self.tasks_checkboxes["TraduccionEjemplo"].setEnabled(state > 0))
        api_group = QGroupBox("2. API Keys de Gemini")
        api_layout = QFormLayout(api_group)
        self.api_key_1_edit = QLineEdit(self.config["api_keys"][0]); self.api_key_1_edit.setEchoMode(QLineEdit.EchoMode.Password)
        self.api_key_2_edit = QLineEdit(self.config["api_keys"][1]); self.api_key_2_edit.setEchoMode(QLineEdit.EchoMode.Password)
        self.api_key_3_edit = QLineEdit(self.config["api_keys"][2]); self.api_key_3_edit.setEchoMode(QLineEdit.EchoMode.Password)
        api_layout.addRow("API Key 1:", self.api_key_1_edit)
        api_layout.addRow("API Key 2:", self.api_key_2_edit)
        api_layout.addRow("API Key 3:", self.api_key_3_edit)
        # --- INICIO: Añadir instrucciones para API Keys ---
        instructions_text = (
            'Obtén tu API key desde <a href="https://aistudio.google.com/apikey">Google AI Studio</a>. '
            'Se recomiendan múltiples keys para evitar interrupciones por límites de uso; '
            'el add-on las usará en orden si una falla.'
        )

        instructions_label = QLabel(instructions_text)
        instructions_label.setTextFormat(Qt.TextFormat.RichText)  # Permite HTML
        instructions_label.setOpenExternalLinks(True)  # Hace que los links se abran en el navegador
        instructions_label.setWordWrap(True)  # Ajusta el texto si la ventana es pequeña

        # Añadimos la etiqueta al final del formulario
        api_layout.addRow(instructions_label)
        # --- FIN: Añadir instrucciones para API Keys ---
        generate_layout.addWidget(tasks_group, 1)
        generate_layout.addWidget(api_group, 2)

        # --- PESTAÑA "PROMPTS" (REDiseñada) ---
        prompts_tab = QWidget()
        prompts_layout_wrapper = QVBoxLayout(prompts_tab)
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll_content = QWidget()
        prompts_layout = QFormLayout(scroll_content)
        prompts_layout.setRowWrapPolicy(QFormLayout.RowWrapPolicy.WrapAllRows) # Mejora el ajuste de texto

        # Reemplaza el bloque 'self.prompt_edits = { ... }' por este:
        self.prompt_edits = {
            "definition_instruction": QLineEdit(self.config["prompts"].get("definition_instruction", self.DEFAULT_PROMPTS["definition_instruction"])),
            "notes_instruction": QTextEdit(self.config["prompts"].get("notes_instruction", self.DEFAULT_PROMPTS["notes_instruction"])),
            "example_sentence_instruction": QLineEdit(self.config["prompts"].get("example_sentence_instruction", self.DEFAULT_PROMPTS["example_sentence_instruction"])),
            "example_translation_instruction": QLineEdit(self.config["prompts"].get("example_translation_instruction", self.DEFAULT_PROMPTS["example_translation_instruction"])),
            "image_query_template": QLineEdit(self.config["prompts"].get("image_query_template", self.DEFAULT_PROMPTS["image_query_template"]))
        }

        # Configurar altura del QTextEdit para "Notas"
        self.prompt_edits["notes_instruction"].setFixedHeight(60)

        # Añadir los campos al layout con descripciones claras
        prompts_layout.addRow(QLabel("<b>Definiciones (Sinónimos):</b><br><i>Instrucción para la IA. Se le pedirá analizar '{word}' en '{sentence}'.</i>"), self.prompt_edits["definition_instruction"])
        prompts_layout.addRow(QLabel("<b>Notas:</b><br><i>Instrucción para la IA. Se le pedirá analizar '{word}' en '{sentence}'.</i>"), self.prompt_edits["notes_instruction"])
        prompts_layout.addRow(QLabel("<b>Frase de Ejemplo:</b><br><i>Instrucción para la IA. Se le pedirá analizar '{word}' en '{sentence}'.</i>"), self.prompt_edits["example_sentence_instruction"])
        prompts_layout.addRow(QLabel("<b>Traducción del Ejemplo:</b><br><i>Instrucción para la IA. Se le pedirá analizar la frase de ejemplo generada.</i>"), self.prompt_edits["example_translation_instruction"])

        # Separador visual
        line = QFrame()
        line.setFrameShape(QFrame.Shape.HLine)
        line.setFrameShadow(QFrame.Shadow.Sunken)
        prompts_layout.addRow(line)

        prompts_layout.addRow(QLabel("<b>Imagen (Búsqueda en Google):</b><br><i>Plantilla para la consulta de búsqueda. Usa {word} y {example_sentence}.</i>"), self.prompt_edits["image_query_template"])

        scroll.setWidget(scroll_content)
        prompts_layout_wrapper.addWidget(scroll)

        # Botón para Resetear
        self.reset_prompts_button = QPushButton("Restablecer Prompts a los Valores por Defecto")
        self.reset_prompts_button.clicked.connect(self.on_reset_prompts)
        prompts_layout_wrapper.addWidget(self.reset_prompts_button, 0, Qt.AlignmentFlag.AlignRight)

        tabs.addTab(generate_tab, "Generar")
        tabs.addTab(prompts_tab, "Prompts")

        button_layout = QHBoxLayout()
        self.generate_button = QPushButton("Generar")
        self.close_button = QPushButton("Cerrar")
        button_layout.addStretch()
        button_layout.addWidget(self.generate_button)
        button_layout.addWidget(self.close_button)
        main_layout.addLayout(button_layout)

        self.generate_button.clicked.connect(self.on_generate)
        self.close_button.clicked.connect(self.accept)

        # --- CAMBIO: Centrar la ventana al crearla ---
        center_on_parent(self, self.browser)

    def save_config(self):
        self.config["api_keys"] = [
            self.api_key_1_edit.text(),
            self.api_key_2_edit.text(),
            self.api_key_3_edit.text()
        ]
        self.config["prompts"] = {
            key: editor.text() if isinstance(editor, QLineEdit) else editor.toPlainText()
            for key, editor in self.prompt_edits.items()
        }
        self.enricher.save_config(self.config)

    def on_reset_prompts(self):
        from aqt.utils import askUser, tooltip
        if not askUser("¿Seguro que quieres restablecer todas las instrucciones de los prompts a sus valores por defecto?"):
            return

        for key, editor in self.prompt_edits.items():
            default_value = self.DEFAULT_PROMPTS.get(key, "")
            if isinstance(editor, QLineEdit):
                editor.setText(default_value)
            else: # QTextEdit
                editor.setPlainText(default_value)

        tooltip("Prompts restablecidos a los valores por defecto.")

    def on_generate(self):
        self.save_config()
        selected_tasks = {task_name: checkbox.isChecked() for task_name, checkbox in self.tasks_checkboxes.items()}

        if not any(selected_tasks.values()):
            showInfo("Por favor, seleccione al menos un campo para rellenar.")
            return

        self.progress_dialog = ProgressDialog(self)

        self.enricher.signals.log_message.connect(self.progress_dialog.log)
        self.enricher.signals.progress_update.connect(self.progress_dialog.update_progress)
        self.enricher.signals.finished.connect(self.progress_dialog.on_finished)
        self.enricher.signals.finished.connect(lambda success, msg: self.browser.search() if success else None)

        payload = TaskPayload(
            api_keys=self.config["api_keys"], prompts=self.config["prompts"],
            tasks_to_run=selected_tasks
        )
        self.enricher.run(payload)

        # --- CAMBIO: Centrar la ventana de progreso antes de mostrarla ---
        center_on_parent(self.progress_dialog, self)
        self.progress_dialog.exec()

    # --- CAMBIO: Eliminamos closeEvent porque ya no usamos saveGeom ---
