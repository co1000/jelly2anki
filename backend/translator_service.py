# backend/translator_service.py

from flask import Flask, request, jsonify
from deep_translator import GoogleTranslator
from waitress import serve
import logging
from bs4 import BeautifulSoup # <-- 1. AÑADE ESTA IMPORTACIÓN

# Configurar logging para ver errores
logging.basicConfig(level=logging.INFO)

app = Flask(__name__)

@app.route('/translate', methods=['POST'])
def translate_text():
    data = request.get_json()
    if not data or 'texts' not in data:
        return jsonify({"error": "Se requiere un array de 'texts'."}), 400

    texts_to_translate = data.get('texts')
    target_lang = data.get('targetLang', 'es')

    try:
        logging.info(f"Traduciendo {len(texts_to_translate)} textos a '{target_lang}'...")

        translator = GoogleTranslator(source='auto', target=target_lang)
        translated_texts_raw = translator.translate_batch(texts_to_translate)

        # --- 2. INICIO DEL NUEVO CÓDIGO DE LIMPIEZA ---
        # Creamos una nueva lista para guardar los textos limpios
        cleaned_translations = []
        if translated_texts_raw: # Nos aseguramos de que la lista no esté vacía
            for text in translated_texts_raw:
                # Usamos BeautifulSoup para parsear el texto y obtener solo el contenido sin etiquetas
                soup = BeautifulSoup(text, 'html.parser')
                cleaned_translations.append(soup.get_text())
        # --- FIN DEL NUEVO CÓDIGO DE LIMPIEZA ---

        logging.info("Traducción completada y limpiada con éxito.")
        # --- 3. CAMBIO: Devolvemos la lista limpia en lugar de la original ---
        return jsonify({"translations": cleaned_translations})

    except Exception as e:
        logging.error(f"Ocurrió un error durante la traducción: {e}")
        return jsonify({"error": "El servicio de traducción falló.", "details": str(e)}), 500

def run_server():
    """Función para iniciar el servidor Waitress."""
    print("🚀 Microservicio de Traducción en Python listo en http://127.0.0.1:5001")
    serve(app, host='127.0.0.1', port=5001)

if __name__ == '__main__':
    run_server()
