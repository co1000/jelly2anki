# ai_service.py (Versión Final Definitiva)
from flask import Flask, request, jsonify
import requests, logging, re, json, time
from waitress import serve

GEMINI_API_URL_TEMPLATE = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
app = Flask(__name__)

@app.route('/get-enrichment', methods=['POST'])
def get_card_enrichment():
    data = request.get_json()
    # Ahora esperamos 'apiKeys' (una lista) en lugar de 'apiKey'
    if not data or not all(k in data for k in ['word', 'sentence', 'promptTemplate', 'apiKeys']):
        return jsonify({"error": "Faltan parámetros requeridos."}), 400

    word = data['word']
    api_keys = [key for key in data['apiKeys'] if key] # Filtramos las claves vacías
    final_prompt = data['promptTemplate']

    if not api_keys:
        return jsonify({"error": "No se proporcionaron API keys válidas."}), 400

    logging.info(f"Enviando petición a Gemini para la palabra: '{word}' (usando {len(api_keys)} claves)")

    last_error = None
    # --- INICIO DE LA LÓGICA DE ROTACIÓN ---
    for api_key in api_keys:
        api_url = GEMINI_API_URL_TEMPLATE.format(api_key=api_key)
        headers = {"Content-Type": "application/json"}
        payload = { "contents": [{"parts": [{"text": final_prompt}]}] }

        text_content = ""
        try:
            response = requests.post(api_url, headers=headers, json=payload, timeout=60)

            if response.status_code == 429:
                logging.warning(f"API Key terminando en '...{api_key[-4:]}' ha alcanzado el límite. Probando la siguiente.")
                last_error = {"error": "Límite de peticiones alcanzado.", "details": response.text}
                continue

            response.raise_for_status()

            ai_response_data = response.json()

            if 'candidates' in ai_response_data and ai_response_data['candidates']:
                text_content = ai_response_data['candidates'][0]['content']['parts'][0]['text']
                logging.info(f"Respuesta recibida de la IA con la clave '...{api_key[-4:]}'")

                if text_content.strip().startswith("```json"):
                    text_content = text_content.strip()[7:-3]

                parsed_data = json.loads(text_content)
                return jsonify(parsed_data)
            else:
                error_info = ai_response_data.get('promptFeedback', {}).get('blockReason', 'Respuesta inesperada')
                logging.warning(f"Gemini bloqueó la respuesta: {error_info}. Probando la siguiente clave.")
                last_error = {"error": f"Gemini bloqueó la respuesta: {error_info}"}
                continue

        except requests.exceptions.HTTPError as http_err:
            error_details = http_err.response.text if http_err.response else str(http_err)
            logging.error(f"Error HTTP de la API de Gemini: {http_err} - {error_details}")
            last_error = {"error": f"La API de Gemini devolvió un error: {error_details}"}
            if http_err.response and 400 <= http_err.response.status_code < 500:
                continue
            else:
                break
        except json.JSONDecodeError:
            logging.error(f"La IA no devolvió un JSON válido. Respuesta: {text_content}")
            last_error = {"error": "La IA no devolvió un JSON válido."}
            continue # Probar con la siguiente clave
        except Exception as e:
            logging.error(f"Error inesperado procesando la clave '...{api_key[-4:]}': {e}")
            last_error = {"error": "Ocurrió un error interno en el microservicio de IA.", "details": str(e)}
            continue
    # --- FIN DE LA LÓGICA DE ROTACIÓN ---

    logging.error("Todas las API keys fallaron.")
    return jsonify(last_error or {"error": "No se pudo obtener una respuesta de la IA después de probar todas las claves."}), 500

def run_server():
    port = 5003
    print(f"-> Microservicio de IA (GEMINI - JSON Mode) en Python listo en http://127.0.0.1:{port}")
    serve(app, host='127.0.0.1', port=port)

if __name__ == '__main__':
    run_server()
