# backend/scraper_service.py

from flask import Flask, request, jsonify
from curl_cffi import requests
from bs4 import BeautifulSoup
from waitress import serve
import logging

logging.basicConfig(level=logging.INFO)
app = Flask(__name__)

@app.route('/scrape-reverso', methods=['POST'])
def scrape_reverso():
    data = request.get_json()
    word = data.get('word')
    if not word:
        return jsonify({"error": "Falta la palabra."}), 400

    url = f"https://context.reverso.net/translation/english-spanish/{word}"
    headers = {
        # Usamos un User-Agent común, pero la magia la hace `impersonate`
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Safari/537.36"
    }

    try:
        # La clave está en `impersonate`. Cambiamos a una versión más común.
        response = requests.get(url, headers=headers, impersonate="chrome110", timeout=15) # <-- CAMBIA ESTA LÍNEA
        response.raise_for_status()

        soup = BeautifulSoup(response.content, 'html.parser')

        examples = []
        # Buscamos por la clase 'example' y limitamos a 10
        for el in soup.select('div.example', limit=10):
            src_text = el.select_one('div.src.ltr')
            trg_text = el.select_one('div.trg.ltr')

            if src_text and trg_text:
                en_sentence = ' '.join(src_text.text.strip().split())
                es_sentence = ' '.join(trg_text.text.strip().split())
                if en_sentence and es_sentence:
                    examples.append({"en": en_sentence, "es": es_sentence})

        logging.info(f"Scraping para '{word}' exitoso. Encontrados {len(examples)} ejemplos.")
        return jsonify({"examples": examples})

    except Exception as e:
        logging.error(f"Error al scrapear Reverso para '{word}': {e}")
        return jsonify({"error": "No se pudo obtener datos de Reverso", "details": str(e)}), 500

def run_server():
    """Función para iniciar el servidor Waitress."""
    # --- CAMBIO AQUÍ ---
    print("🚀 Microservicio de Scraping en Python listo en http://127.0.0.1:5002")
    serve(app, host='127.0.0.1', port=5002)

if __name__ == '__main__':
    run_server()
