# backend/image_service.py (Versión FINAL: Google Serper + Filtro de Integridad)

from flask import Flask, request, jsonify
from waitress import serve
import requests
import logging
import os, time, random, re

# === CONFIGURACIÓN ===
SERPER_API_KEY = os.getenv("SERPER_API_KEY", "")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

app = Flask(__name__)

def clean_text(text):
    """Elimina etiquetas HTML y limpia el texto de la definición."""
    if not text: return ""
    # 1. Quitar etiquetas HTML como <b> o <i>
    text = re.sub(r'<[^>]+>', '', text)
    # 2. Quitar llaves de Anki o saltos de línea
    text = text.replace('\n', ' ').replace('\r', '')
    return " ".join(text.split())

def extract_search_terms(text):
    """Prepara la definición para la búsqueda en Google."""
    cleaned = clean_text(text)

    # Si la definición es muy corta (1-3 palabras), la usamos tal cual
    words = cleaned.split()
    if len(words) <= 3:
        return cleaned

    stop_words = {
        "a", "about", "after", "again", "also", "an", "because", "been", "being", "from",
        "have", "into", "more", "most", "only", "over", "some", "such", "than",
        "that", "their", "there", "these", "they", "this", "those", "through",
        "near", "the", "under", "very", "what", "when", "where", "which", "while", "with", "would"
    }
    terms = [word for word in re.findall(r"[A-Za-z][A-Za-z'-]*", cleaned) if word.lower() not in stop_words]
    return " ".join(terms[:4] or words[:4])

def fetch_from_serper(query):
    """Llama a la API de Serper para obtener resultados reales de Google Images."""
    if not SERPER_API_KEY:
        logging.warning("SERPER_API_KEY no está configurada; se omite la búsqueda de imágenes.")
        return []
    try:
        url = "https://google.serper.dev/images"
        payload = {"q": query, "gl": "us", "hl": "en"}
        headers = {
            'X-API-KEY': SERPER_API_KEY,
            'Content-Type': 'application/json'
        }
        response = requests.post(url, headers=headers, json=payload, timeout=10)
        response.raise_for_status()
        data = response.json()

        if 'images' in data:
            return [img['imageUrl'] for img in data['images']]
    except Exception as e:
        logging.error(f"Error en Serper API: {e}")
    return []

@app.route('/find-and-save-image', methods=['POST'])
def find_and_save_image():
    data = request.get_json()
    if not data or 'searchQuery' not in data:
        return jsonify({"error": "No se recibió searchQuery"}), 400

    raw_query = data['searchQuery'] # Aquí recibimos la definición de Anki
    media_path = data['ankiMediaPath']

    # 1. Limpiar y procesar la definición
    keywords = extract_search_terms(raw_query)
    # Añadimos "photo" para asegurar que Google traiga imágenes reales
    full_search = f"{keywords} photo"

    logging.info(f"Recibido: '{raw_query[:50]}...'")
    logging.info(f"Buscando en Google: '{full_search}'")

    # 2. Obtener URLs de Google vía Serper
    urls = fetch_from_serper(full_search)

    if not urls:
        return jsonify({"error": "No se encontraron imágenes en Google"}), 404

    # 3. Descargar con FILTRO DE CALIDAD (Evita iconos rotos)
    random.shuffle(urls) # Variedad
    for url in urls[:15]: # Intentamos con las primeras 15
        try:
            # Simulamos navegador para evitar bloqueos en la descarga
            headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
            img_res = requests.get(url, headers=headers, timeout=8)

            # VERIFICACIÓN: ¿Es una imagen real y pesa más de 5KB?
            if img_res.status_code == 200:
                content_type = img_res.headers.get('Content-Type', '')
                if 'image' in content_type and len(img_res.content) > 5000:

                    # Generar nombre único
                    filename = f"jfm_{int(time.time()*1000)}.jpg"
                    full_path = os.path.join(media_path, filename)

                    with open(full_path, 'wb') as f:
                        f.write(img_res.content)

                    logging.info(f"ÉXITO: {filename} ({len(img_res.content)} bytes)")
                    return jsonify({"success": True, "filename": filename})
                else:
                    logging.warning(f"Omitiendo imagen corrupta o pequeña: {url[:50]}...")
        except Exception:
            continue

    return jsonify({"error": "No se pudo descargar ninguna imagen válida"}), 500

def run_server():
    PORT = 5004
    print(f"-> SERVIDOR GOOGLE IMAGES (API Serper) ACTIVO en puerto {PORT}")
    serve(app, host='127.0.0.1', port=PORT)


if __name__ == '__main__':
    run_server()
