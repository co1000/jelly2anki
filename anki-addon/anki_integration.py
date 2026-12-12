# anki_integration.py (Versión con Microservicios y nueva lógica de búsqueda visual)
import os
import json
import threading
import re
import urllib.request
from dataclasses import dataclass
from aqt import mw
from aqt.utils import tooltip
from aqt.qt import QObject, pyqtSignal

# El nombre del archivo de configuración
CONFIG_FILE = os.path.join(os.path.dirname(__file__), "config.json")

DEFAULT_CONFIG = {
    "api_keys": ["", "", ""],
    "prompts": {
        "definition_instruction": "Up to 3 relevant English synonyms, comma-separated. No labels.",
        "notes_instruction": "Simple Spanish definition and usage notes. Use <b> and <i> HTML tags.",
        "example_sentence_instruction": "A new, different example sentence in English, keeping it natural and clear.",
        "example_translation_instruction": "The Spanish translation of the sentence.",
        "image_query_template": "simple vector illustration"
    }
}

# Campos que esperamos que la IA genere
TEXT_FIELDS = ["Definiciones", "FraseEjemplo", "TraduccionEjemplo", "Notas"]
IMAGE_FIELD = "NotaImagen"


def post_json(url, payload, timeout):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))

@dataclass
class TaskPayload:
    api_keys: list
    prompts: dict
    tasks_to_run: dict

class WorkerSignals(QObject):
    log_message = pyqtSignal(str)
    progress_update = pyqtSignal(int, int)
    finished = pyqtSignal(bool, str)

class AnkiEnricher(QObject):
    def __init__(self, note_ids):
        super().__init__()
        self.note_ids = note_ids
        self.signals = WorkerSignals()
        self.mw = mw
        self._is_running = False # Nuevo flag de estado

    def is_running(self):
        return self._is_running

    def get_config(self):
        if not os.path.exists(CONFIG_FILE):
            return DEFAULT_CONFIG.copy() # Devolver una copia para evitar modificaciones accidentales
        try:
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                user_config = json.load(f)

            # Verificamos si las claves principales existen y las fusionamos con los valores por defecto
            # Esto asegura que si añadimos nuevas claves en el futuro, el add-on no se rompa
            config = DEFAULT_CONFIG.copy()
            config.update(user_config) # El config del usuario sobrescribe los valores por defecto

            if "prompts" in user_config:
                config["prompts"] = DEFAULT_CONFIG["prompts"].copy()
                config["prompts"].update(user_config["prompts"])

            return config
        except (IOError, json.JSONDecodeError):
            return DEFAULT_CONFIG.copy()

    def save_config(self, config_data):
        try:
            with open(CONFIG_FILE, "w", encoding="utf-8") as f:
                json.dump(config_data, f, indent=4)
        except IOError as e:
            self.signals.log_message.emit(f"Error al guardar configuración: {e}")

    def run(self, payload: TaskPayload):
        if self._is_running:
            return
        self._is_running = True
        thread = threading.Thread(target=self._worker_thread, args=(payload,))
        thread.daemon = True
        thread.start()

    def _worker_thread(self, payload: TaskPayload):
        try:
            total = len(self.note_ids)
            success_count = 0

            for i, nid in enumerate(self.note_ids):
                self.signals.progress_update.emit(i + 1, total)
                note = self.mw.col.get_note(nid)

                # --- CAMBIO 1: Asegurarnos de tener la PALABRA real para la IA ---
                # Si tu campo donde está la palabra a estudiar se llama "Palabra", ponlo aquí.
                # Si se llama "Ingles", déjalo como note["Ingles"].
                # No uses "Definiciones" aquí porque si está vacío, el código se detiene.
                target_word = note["Ingles"]
                source_sentence = note["Ingles"]

                if not target_word:
                    self.signals.log_message.emit(f"AVISO: Tarjeta {nid} omitida, campo vacío.")
                    continue

                self.signals.log_message.emit(f"Procesando '{target_word}'...")
                generated_data = {}

                # 1. GENERAR TEXTOS (Definiciones, Notas, etc.)
                tasks_part1 = ["Definiciones", "Notas", "FraseEjemplo"]
                if any(payload.tasks_to_run.get(k) for k in tasks_part1):
                    try:
                        prompt1_parts = {
                            "synonyms_definition": f"Analyze '{target_word}' in '{source_sentence}'. Instruction: {payload.prompts['definition_instruction']}",
                            "rich_text_notes": (
                                f"Analyze the word '{target_word}' in the context of the sentence '{source_sentence}'. "
                                f"Follow this user instruction: \"{payload.prompts['notes_instruction']}\"."
                            ),
                            "exampleSentence": f"Analyze '{target_word}' in '{source_sentence}'. Instruction: {payload.prompts['example_sentence_instruction']}"
                        }
                        prompt1 = (
                            f"Process the following requests and respond with a single JSON object containing the keys "
                            f"\"synonyms_definition\", \"rich_text_notes\", and \"exampleSentence\".\n\n"
                            f"Request 1: {prompt1_parts['synonyms_definition']}\n"
                            f"Request 2: {prompt1_parts['rich_text_notes']}\n"
                            f"Request 3: {prompt1_parts['exampleSentence']}"
                        )
                        data = post_json("http://127.0.0.1:5003/get-enrichment", {
                            "word": target_word, "sentence": source_sentence,
                            "promptTemplate": prompt1, "apiKeys": payload.api_keys
                        }, timeout=60)
                        generated_data.update(data)

                        if payload.tasks_to_run.get("Definiciones") and "Definiciones" in note.keys(): note["Definiciones"] = data.get("synonyms_definition", "")
                        if payload.tasks_to_run.get("Notas") and "Notas" in note.keys(): note["Notas"] = data.get("rich_text_notes", "")
                        if payload.tasks_to_run.get("FraseEjemplo") and "FraseEjemplo" in note.keys(): note["FraseEjemplo"] = data.get("exampleSentence", "")
                        self.signals.log_message.emit("  - Campos de texto: OK")
                    except Exception as e:
                        self.signals.log_message.emit(f"  - ERROR en Parte 1: {e}")

                # 2. GENERAR LA TRADUCCIÓN DEL EJEMPLO (Se mantiene igual que la versión anterior)
                if payload.tasks_to_run.get("TraduccionEjemplo"):
                    example_sent = generated_data.get("exampleSentence") or note["FraseEjemplo"]
                    if example_sent:
                        try:
                            prompt2 = (
                                f"Analyze the following sentence: \"{example_sent}\". "
                                f"Instruction: {payload.prompts['example_translation_instruction']}. "
                                f"Respond with a JSON object with one key \"translationExample\"."
                            )
                            data = post_json("http://127.0.0.1:5003/get-enrichment", {
                                "word": target_word, "sentence": source_sentence,
                                "promptTemplate": prompt2, "apiKeys": payload.api_keys
                            }, timeout=60)
                            if "TraduccionEjemplo" in note.keys():
                                note["TraduccionEjemplo"] = data.get("translationExample", "")
                            self.signals.log_message.emit("  - TraduccionEjemplo: OK")
                        except Exception as e:
                            self.signals.log_message.emit(f"  - ERROR en Traduccion: {e}")
                    else:
                        self.signals.log_message.emit("  - AVISO: Se omitió TraduccionEjemplo.")

                # 3. GENERAR IMAGEN (CAMBIO CRUCIAL AQUÍ)
                if payload.tasks_to_run.get("NotaImagen"):
                    try:
                        anki_media_path = os.path.join(self.mw.pm.profileFolder(), "collection.media")

                        # PRIORIDAD DE BÚSQUEDA:
                        # Usamos la definición recién generada por la IA (ej: "hand towel")
                        # Si no hay nada, usamos la palabra principal.
                        search_query = generated_data.get("synonyms_definition") or note["Definiciones"] or target_word

                        self.signals.log_message.emit(f"  - Buscando imagen para: '{search_query[:30]}...'")

                        data = post_json(
                            "http://127.0.0.1:5004/find-and-save-image",
                            {
                                "searchQuery": search_query,
                                "ankiMediaPath": anki_media_path
                            },
                            timeout=30
                        )

                        if data.get("success") and IMAGE_FIELD in note.keys():
                            filename = data.get("filename")
                            note[IMAGE_FIELD] = f'<img src="{filename}">'
                            self.signals.log_message.emit(f"  - Imagen: OK")
                    except Exception as e:
                        self.signals.log_message.emit(f"  - ERROR al obtener imagen: {e}")

                note.flush()
                success_count += 1

            self.signals.progress_update.emit(total, total)
            self.signals.finished.emit(True, f"{success_count} tarjetas listas.")
        except Exception as e:
            self.signals.finished.emit(False, str(e))
        finally:
            self._is_running = False
