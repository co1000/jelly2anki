// backend/server.js (v4 - Guardado de Config Completo)

process.on('uncaughtException', (err, origin) => { console.error('!! ERROR NO CONTROLADO !!', { error: err.stack, origin }); });
console.log('--- [SERVER.JS SISTEMA 2 ESTADOS] Iniciando ---');

const express = require('express');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const http = require('http');
const axios = require('axios');
const Database = require('better-sqlite3');
require('dotenv').config();
const vocabService = require('./services/vocabService');


const PORT = 3000;
const basePath = __dirname;

// --- UbicaciÃ³n de datos centralizada en AppData (VersiÃ³n Simplificada) ---
const APP_DATA_PATH = path.join(process.env.APPDATA || (process.platform == 'darwin' ? process.env.HOME + '/Library/Preferences' : process.env.HOME), "JellyfinMiner");

// Asegurarse de que la carpeta exista (por si acaso se ejecuta en desarrollo)
if (!fs.existsSync(APP_DATA_PATH)) {
    fs.mkdirSync(APP_DATA_PATH, { recursive: true });
}

const CONFIG_PATH = path.join(APP_DATA_PATH, 'user_config.json');
const wordStatusDbPath = path.join(APP_DATA_PATH, 'jfm_word_status.db');
// --- Fin del bloque ---

const miningDbPath = path.join(APP_DATA_PATH, 'mining.db');
const legacyMiningDbPath = path.join(basePath, 'database', 'mining.db');
if (!fs.existsSync(miningDbPath) && fs.existsSync(legacyMiningDbPath)) {
    fs.copyFileSync(legacyMiningDbPath, miningDbPath);
}
const ankiConnectUrl = 'http://127.0.0.1:8765';

const wordStatusDb = new Database(wordStatusDbPath);
wordStatusDb.exec(`CREATE TABLE IF NOT EXISTS word_status (lemma TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('hard', 'known', 'mined')));`); // <-- PequeÃ±a correcciÃ³n: AÃ±adir 'mined' al CHECK

// --- INICIO DEL BLOQUE DE MIGRACIÃ“N ROBUSTO (v2) ---
try {
    console.log('[DB Migration] Verificando estructura de la base de datos...');

    // 1. Comprobamos si la migraciÃ³n es necesaria leyendo el esquema de la tabla.
    const tableInfo = wordStatusDb.prepare("PRAGMA table_info(word_status)").all();
    const sqlSchema = wordStatusDb.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='word_status'").get().sql;

    // Si 'mined' ya estÃ¡ en el CHECK constraint, no hacemos nada.
    if (sqlSchema.includes("'mined'")) {
        console.log('[DB Migration] La base de datos ya estÃ¡ en la versiÃ³n mÃ¡s reciente. No se requiere migraciÃ³n.');
    } else {
        console.log('[DB Migration] Esquema antiguo detectado. Iniciando migraciÃ³n de datos...');

        // 2. TransacciÃ³n para asegurar que todo el proceso ocurra o nada ocurra.
        const migrateTransaction = wordStatusDb.transaction(() => {
            // Paso A: Renombrar la tabla vieja
            wordStatusDb.exec('ALTER TABLE word_status RENAME TO word_status_old');
            console.log('[DB Migration] -> Tabla antigua renombrada a word_status_old.');

            // Paso B: Crear la nueva tabla con la estructura CORRECTA
            wordStatusDb.exec(`CREATE TABLE word_status (
                lemma TEXT PRIMARY KEY,
                status TEXT NOT NULL CHECK(status IN ('hard', 'known', 'mined'))
            )`);
            console.log('[DB Migration] -> Nueva tabla word_status creada con el esquema actualizado.');

            // Paso C: Copiar los datos, transformando 'hard' en 'mined'
            const stmt = wordStatusDb.prepare(`
                INSERT INTO word_status (lemma, status)
                SELECT
                    lemma,
                    CASE status
                        WHEN 'hard' THEN 'mined'
                        ELSE status
                    END
                FROM word_status_old
            `);
            const info = stmt.run();
            console.log(`[DB Migration] -> ${info.changes} filas copiadas y transformadas a la nueva tabla.`);

            // Paso D: Eliminar la tabla vieja
            wordStatusDb.exec('DROP TABLE word_status_old');
            console.log('[DB Migration] -> Tabla antigua eliminada.');
        });

        migrateTransaction();
        console.log('[DB Migration] Â¡MigraciÃ³n completada con Ã©xito!');
    }
} catch (error) {
    console.error('[DB Migration] FallÃ³ el script de migraciÃ³n:', error);
    // Si falla, intentamos restaurar por si acaso
    try {
        wordStatusDb.exec('DROP TABLE IF EXISTS word_status');
        wordStatusDb.exec('ALTER TABLE word_status_old RENAME TO word_status');
    } catch (restoreError) {
        console.error('[DB Migration] Â¡FALLO CRÃTICO! No se pudo restaurar la tabla original. Puede que necesites restaurar jfm_word_status.db desde una copia de seguridad.', restoreError);
    }
}
// --- FIN DEL BLOQUE DE MIGRACIÃ“N ROBUSTO (v2) ---

console.log('âœ… Base de datos de estado de palabras (3-estados) verificada.');

const miningDb = new Database(miningDbPath);
miningDb.exec(`CREATE TABLE IF NOT EXISTS sentences (id INTEGER PRIMARY KEY, content TEXT, source_media TEXT, source_timestamp TEXT, video_clip TEXT, target_words TEXT);`);
console.log('âœ… Conectado a la base de datos de minado.');

const PERSISTENT_QUEUE_PATH = path.join(APP_DATA_PATH, 'pending_cards.json');

function loadPersistentCardQueue() {
    try {
        if (!fs.existsSync(PERSISTENT_QUEUE_PATH)) {
            return [];
        }
        const rawQueue = fs.readFileSync(PERSISTENT_QUEUE_PATH, 'utf8');
        const parsedQueue = JSON.parse(rawQueue);
        return Array.isArray(parsedQueue) ? parsedQueue : [];
    } catch (error) {
        console.error('[Queue] No se pudo leer la cola persistente:', error);
        return [];
    }
}

const cardCreationQueue = loadPersistentCardQueue();

function persistCardQueue() {
    try {
        fs.writeFileSync(PERSISTENT_QUEUE_PATH, JSON.stringify(cardCreationQueue, null, 2));
    } catch (error) {
        console.error('[Queue] No se pudo guardar la cola persistente:', error);
    }
}

let isProcessingQueue = false;

function enqueueCard(cardData, options = {}) {
    if (!cardData) return;
    if (options.front) {
        cardCreationQueue.unshift(cardData);
    } else {
        cardCreationQueue.push(cardData);
    }
    persistCardQueue();
}

async function processCardQueue() {
    if (isProcessingQueue || cardCreationQueue.length === 0) return;
    isProcessingQueue = true;
    const cardData = cardCreationQueue.shift();
    persistCardQueue();
    let shouldRetry = false;

    try {
        const stmt = wordStatusDb.prepare(`
            INSERT INTO word_status (lemma, status)
            VALUES (@lemma, 'mined')
            ON CONFLICT(lemma) DO UPDATE SET status='mined';
        `);
        const updateTransaction = wordStatusDb.transaction((words) => {
            for (const item of words) {
                const itemLower = item.toLowerCase();
                stmt.run({ lemma: itemLower });
                if (item.includes(' ')) {
                    vocabService.updatePhraseInCache(itemLower, 'mined');
                } else {
                    const lemma = vocabService.getLemma(itemLower);
                    vocabService.updateWordInCache(lemma, 'mined');
                }
            }
        });

        updateTransaction(cardData.target_words);
        console.log(`[Aprendizaje Permanente] Marcado como 'mined': [${cardData.target_words.join(', ')}]`);

        if (cardData.cardType === 'text') {
            const target = cardData.target_words[0];

            function escapeRegExp(string) {
                return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            }
            const regex = new RegExp(escapeRegExp(target), 'i');

            let found = false;
            const pregunta = cardData.content.replace(regex, (match) => {
                if (!found) {
                    found = true;
                    return `{{c1::${match}}}`;
                }
                return match;
            });

            const finalPregunta = found ? pregunta : `{{c1::${target}}}<br><hr><br>${cardData.content}`;

            const cardNote = {
                deckName: cardData.deckName || 'Minar Web',
                modelName: 'Minar Web',
                fields: {
                    'Fuente': `<a href="${cardData.sourceUrl}">${cardData.sourceTitle}</a>`,
                    'Ingles': finalPregunta,
                    'Palabra': target,
                    'Escribir': ''
                },
                tags: cardData.tags || ['web_mined']
            };
            const result = await invokeAnkiConnect('addNote', { note: cardNote });
            console.log(`Tarjeta de texto (Cloze) creada para "${target}" con ID: ${result}`);

        } else {
            const userConfig = getUserConfig();
            const ANKI_MEDIA_FOLDER = userConfig.ankiPath;
            const { media_details, content, source_timestamp, endTime, target_words, isMerged } = cardData;
            const primaryTarget = target_words[0];

            let ejemploIngles = '';
            let ejemploEspañol = '';

            if (primaryTarget) {
                try {
                    console.log(`[Reverso] Buscando ejemplos para: "${primaryTarget}"`);
                    const response = await axios.post('http://127.0.0.1:5002/scrape-reverso', { word: primaryTarget });
                    if (response.data.examples && response.data.examples.length > 0) {
                        ejemploIngles = response.data.examples[0].en;
                        ejemploEspañol = response.data.examples[0].es;
                        console.log('[Reverso] Ejemplo encontrado.');
                    } else {
                        console.log('[Reverso] No se encontraron ejemplos.');
                    }
                } catch (error) {
                    console.error(`[Reverso] Fallo la obtencion de ejemplos: ${error.message}`);
                }
            }

            if (!ANKI_MEDIA_FOLDER || !fs.existsSync(ANKI_MEDIA_FOLDER)) throw new Error(`Carpeta de medios de Anki no encontrada: "${ANKI_MEDIA_FOLDER}"`);

            const searchPaths = [userConfig.seriesPath, userConfig.moviesPath].filter(Boolean);
            const videoFilePath = findFileSmart(searchPaths, media_details);
            if (!videoFilePath) throw new Error('Archivo de video no encontrado.');

            const clipFilename = `${isMerged ? 'clip_merged' : 'clip'}_${Date.now()}.webm`;
            await createMediaClip(videoFilePath, source_timestamp, endTime, clipFilename, ANKI_MEDIA_FOLDER);

            const defaultTags = isMerged ? ['jellyfin_mined', 'merged'] : ['jellyfin_mined'];
            const customTags = userConfig.ankiTags ? userConfig.ankiTags.trim().split(/[\s,]+/).filter(Boolean) : [];
            const finalTags = [...new Set([...defaultTags, ...customTags])];

            let highlightedContent = content;
            if (primaryTarget) {
                const regex = new RegExp(`\\b(${primaryTarget.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')})\\b`, 'gi');
                highlightedContent = content.replace(regex, '<span style="color: #9cfba6; font-weight: bold;">$1</span>');
            }

            const cardNote = {
                deckName: userConfig.ankiDeckName,
                modelName: userConfig.ankiModelName,
                fields: {
                    'Palabra': primaryTarget || '',
                    'Ingles': highlightedContent,
                    'Imagen': clipFilename,
                    'MediaRef': `[sound:${clipFilename}]`,
                    'Español': '',
                    'Notas': '',
                    'FuenteSimple': media_details.series || media_details.fullTitle,
                    'Episodio': media_details.episode || '',
                    'Timestamp': String(source_timestamp),
                    'PalabrasMinadas': target_words.join(', '),
                    'FraseEjemplo': ejemploIngles,
                    'TraduccionEjemplo': ejemploEspañol
                },
                tags: finalTags,
                options: { allowDuplicate: true }
            };

            const ankiResult = await invokeAnkiConnect('addNote', { note: cardNote });
            console.log(`Tarjeta ${isMerged ? 'FUSIONADA' : ''} añadida a Anki con ID:`, ankiResult);
            miningDb.prepare('INSERT INTO sentences (content, source_media, source_timestamp, video_clip, target_words) VALUES (?, ?, ?, ?, ?)').run(content.replace(/<[^>]*>?/gm, ''), media_details.fullTitle, source_timestamp, clipFilename, target_words.join(','));
        }
    } catch (error) {
        shouldRetry = true;
        enqueueCard(cardData, { front: true });
        console.error('[Queue] Error:', error.stack);
        console.log('[Queue] La tarjeta fallo y fue reencolada para reintento.');
    } finally {
        isProcessingQueue = false;
        if (shouldRetry) {
            setTimeout(processCardQueue, 5000);
        } else {
            process.nextTick(processCardQueue);
        }
    }
}

if (cardCreationQueue.length > 0) {
    console.log(`[Queue] ${cardCreationQueue.length} tarjetas pendientes cargadas desde disco.`);
    process.nextTick(processCardQueue);
}
function getUserConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        }
    } catch (error) { console.error("Error al leer user_config.json:", error); }
    // Los valores por defecto siguen siendo importantes si el archivo estÃ¡ corrupto o vacÃ­o
    return {
        seriesPath: '', moviesPath: '', ankiPath: '', ankiDeckName: 'Jellyfin Mining',
        ankiModelName: 'TarjetaMinado', ankiProfilePath: '', enableAnkiMorphs: false
    };
}

function normalizeString(str) { if (!str) return ''; return str.replace(/[:*?"<>|'â€™]/g, '').replace(/[\s._-]/g, '').toLowerCase(); }
function extractSeasonEpisode(text) { const match = text.match(/[Ss]([0-9]{1,2})[._: ]?[Ee]([0-9]{1,3})/); if (match) { return { season: parseInt(match[1], 10), episode: parseInt(match[2], 10) }; } return null; }
async function invokeAnkiConnect(action, params = {}) { try { const agent = new http.Agent({ keepAlive: false }); const response = await axios.post(ankiConnectUrl, { action, version: 6, params }, { httpAgent: agent }); if (response.data.error) { throw new Error(response.data.error); } return response.data.result; } catch (error) { console.error(`Error en AnkiConnect (${action}):`, error.message); throw new Error(`No se pudo conectar a Anki. Â¿EstÃ¡ abierto con AnkiConnect?`); } }
function findFileSmart(searchPaths, mediaDetails) {
    console.log('ðŸ”Ž Iniciando bÃºsqueda inteligente:', mediaDetails);

    const { series, episode } = mediaDetails;
    if (!series) {
        console.log('-> Faltan detalles del tÃ­tulo.');
        return null;
    }

    let bestMatch = null;
    let highestScore = -1;

    function search(currentDir) {
        try {
            const items = fs.readdirSync(currentDir, { withFileTypes: true });
            for (const item of items) {
                const fullPath = path.join(currentDir, item.name);
                if (item.isDirectory()) {
                    search(fullPath);
                } else if (['.mkv', '.mp4', '.avi', '.webm'].includes(path.extname(item.name).toLowerCase())) {
                    const baseName = path.basename(item.name, path.extname(item.name));
                    let currentScore = 0;

                    const normalizedBaseName = normalizeString(baseName);
                    const normalizedSeriesName = normalizeString(series.replace(/\s*\(\d{4}\)$/, ''));

                    if (!normalizedBaseName.includes(normalizedSeriesName)) {
                        continue;
                    }
                    currentScore += 50;

                    if (episode) {
                        const jellyfinSE = extractSeasonEpisode(episode);
                        if (!jellyfinSE) continue;
                        const fileSE = extractSeasonEpisode(baseName);
                        if (fileSE && fileSE.season === jellyfinSE.season && fileSE.episode === jellyfinSE.episode) {
                            currentScore += 100;
                        } else {
                            continue;
                        }
                    }
                    else {
                        currentScore += 50;
                    }

                    if (currentScore > highestScore) {
                        highestScore = currentScore;
                        bestMatch = fullPath;
                    }
                }
            }
        } catch (err) { /* Ignorar errores */ }
    }

    if (episode) {
        const seriesPath = searchPaths[0];
        console.log('   Buscando como SERIE en:', [seriesPath]);
        if (seriesPath && fs.existsSync(seriesPath)) search(seriesPath);
    } else {
        const moviesPath = searchPaths[1];
        console.log('   Buscando como PELÃCULA en:', [moviesPath]);
        if (moviesPath && fs.existsSync(moviesPath)) search(moviesPath);
    }

    if (bestMatch) {
        console.log(`âœ… Â¡MEJOR COINCIDENCIA ENCONTRADA!: ${bestMatch}`);
    } else {
        console.error(`âŒ NO SE ENCONTRÃ“ NINGUNA COINCIDENCIA.`);
    }
    return bestMatch;
}
function findSubtitleForVideo(videoFilePath) {
    const videoDir = path.dirname(videoFilePath);
    const videoBaseName = path.basename(videoFilePath, path.extname(videoFilePath));
    const subtitleExtensions = ['.srt', '.vtt', '.ass'];
    console.log(`[Subtitles] Buscando para "${videoBaseName}" en: ${videoDir}`);

    try {
        const filesInDir = fs.readdirSync(videoDir);
        let potentialSubs = [];

        for (const subFile of filesInDir) {
            if (subtitleExtensions.includes(path.extname(subFile).toLowerCase())) {
                potentialSubs.push(subFile);
            }
        }

        const videoSE = extractSeasonEpisode(videoBaseName);
        if (videoSE) {
            for (const subFile of potentialSubs) {
                const subSE = extractSeasonEpisode(subFile);
                if (subSE && subSE.season === videoSE.season && subSE.episode === videoSE.episode) {
                    console.log(`[Subtitles] âœ… Encontrado por SXXEXX: ${subFile}`);
                    return fs.readFileSync(path.join(videoDir, subFile), 'utf8');
                }
            }
        }

        const normalizedVideoBaseName = normalizeString(videoBaseName);
        for (const subFile of potentialSubs) {
            const subBaseName = path.basename(subFile, path.extname(subFile));
            if (normalizeString(subBaseName) === normalizedVideoBaseName) {
                console.log(`[Subtitles] âœ… Encontrado por nombre base: ${subFile}`);
                return fs.readFileSync(path.join(videoDir, subFile), 'utf8');
            }
        }

        if (potentialSubs.length === 1) {
             console.log(`[Subtitles] âœ… Encontrado por ser el Ãºnico subtÃ­tulo en la carpeta: ${potentialSubs[0]}`);
             return fs.readFileSync(path.join(videoDir, potentialSubs[0]), 'utf8');
        }

    } catch (err) {
        console.error('[Subtitles] Error al leer directorio:', err);
    }

    console.log(`[Subtitles] âŒ No se encontraron subtÃ­tulos para el video.`);
    return null;
}
function createMediaClip(filePath, startTime, endTime, outputFilename, ankiMediaPath) {
    return new Promise((resolve, reject) => {
        const duration = parseFloat(endTime) - parseFloat(startTime);

        console.log(`[FFmpeg] Creando clip WebM: startTime=${startTime}, duration=${duration}`);
        if (isNaN(duration) || duration <= 0 || duration > 60) {
            return reject(new Error(`DuraciÃ³n de clip invÃ¡lida o demasiado larga: ${duration} segundos`));
        }

        const outputFullPath = path.join(ankiMediaPath, outputFilename);

        let baseArgs = [
            '-ss', String(startTime),
            '-i', filePath,
            '-t', String(duration),
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-sn'
        ];

        let outputArgs = [
            '-pix_fmt', 'yuv420p',
            '-ac', '2',
            '-c:a', 'libopus',
            '-b:a', '96k',
            '-y'
        ];

        const encodingStrategies = [
            { name: "NVIDIA NVENC", args: ['-c:v', 'vp9_nvenc', '-b:v', '1M'] },
            { name: "Intel QSV", args: ['-c:v', 'vp9_qsv', '-b:v', '1M'] },
            { name: "CPU (ultrafast)", args: ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-speed', '8', '-crf', '35', '-b:v', '0'] }
        ];

        const tryEncode = (index) => {
            if (index >= encodingStrategies.length) {
                return reject(new Error("FFmpeg fallÃ³ con todas las estrategias de codificaciÃ³n."));
            }

            const strategy = encodingStrategies[index];
            const finalArgs = [...baseArgs, ...strategy.args, ...outputArgs, outputFullPath];

            console.log(`[FFmpeg] Intentando con la estrategia: ${strategy.name}`);

            execFile('ffmpeg', finalArgs, (error, stdout, stderr) => {
                if (error) {
                    const shortError = (stderr || error.message || '')
                        .trim()
                        .split(/\r?\n/)
                        .slice(-3)
                        .join(' | ');
                    console.warn(`[FFmpeg] Estrategia "${strategy.name}" fallÃ³. Probando la siguiente...`);
                    if (shortError) {
                        console.warn(`[FFmpeg] Detalle (${strategy.name}): ${shortError}`);
                    }
                    tryEncode(index + 1);
                } else {
                    console.log(`[FFmpeg] âœ… Clip creado exitosamente con la estrategia: ${strategy.name}`);
                    resolve(outputFilename);
                }
            });
        };

        tryEncode(0);
    });
}

const app = express();
app.use(express.json({ limit: '2mb' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

// ====================================================================
// =================== NUEVA LÃ“GICA DE SUBTÃTULOS (MEJORADA) ===========
// ====================================================================

function executeCommand(command, args) {
    return new Promise((resolve, reject) => {
        execFile(command, args, { maxBuffer: 1024 * 1024 * 5 }, (error, stdout, stderr) => {
            if (error) {
                console.error(`Error al ejecutar ${command}: ${stderr}`);
                reject(new Error(`FFmpeg/FFprobe fallÃ³: ${stderr}`));
                return;
            }
            resolve(stdout || stderr);
        });
    });
}


/**
 * Busca subtÃ­tulos existentes (.srt) en la misma carpeta del video.
 * (Esta funciÃ³n no cambia)
 */
function findExistingSrtFiles(videoFilePath) {
    const videoDir = path.dirname(videoFilePath);
    try {
        const files = fs.readdirSync(videoDir);
        return files
            .filter(file => path.extname(file).toLowerCase() === '.srt')
            .map(file => path.join(videoDir, file));
    } catch (e) {
        console.error("Error al buscar archivos .srt existentes:", e);
        return [];
    }
}


/**
 * Endpoint principal para encontrar o crear subtÃ­tulos.
 * (La lÃ³gica interna no cambia, pero se beneficiarÃ¡ del nuevo executeCommand)
 */
app.post('/api/find-or-create-subtitles', async (req, res) => {
    const { media_details } = req.body;
    const config = getUserConfig();
    const searchPaths = [config.seriesPath, config.moviesPath].filter(Boolean);

    try {
        const videoFilePath = findFileSmart(searchPaths, media_details);
        if (!videoFilePath) {
            return res.status(404).json({ status: 'video_not_found', message: 'No se encontrÃ³ el archivo de video en las rutas configuradas.' });
        }

        const existingSrtFiles = findExistingSrtFiles(videoFilePath);
        if (req.body.isRescan !== true && existingSrtFiles.length > 0) {
            console.log(`[Sub-Assistant] Encontrado .srt existente: ${existingSrtFiles[0]}. Saltando anÃ¡lisis.`);
            return res.json({ status: 'srt_found_ready' });
        }

        console.log(`[Sub-Assistant] Analizando pistas de subtÃ­tulos en: ${videoFilePath}`);
        const ffprobeOutput = await executeCommand('ffprobe', [
            '-v', 'quiet', '-print_format', 'json', '-show_streams', videoFilePath
        ]);

        // --- PEQUEÃ‘A MEJORA: Manejar JSON vacÃ­o o invÃ¡lido ---
        let streams = [];
        try {
            streams = JSON.parse(ffprobeOutput).streams || [];
        } catch (e) {
            console.error("Error al parsear la salida de ffprobe. Puede que el archivo estÃ© corrupto o sea inaccesible.");
            console.error("Salida de ffprobe:", ffprobeOutput);
            throw new Error("La salida de ffprobe no fue un JSON vÃ¡lido.");
        }

        const subtitleStreams = streams.filter(s => s.codec_type === 'subtitle');

        const choices = [];

        existingSrtFiles.forEach(srtPath => {
            choices.push({
                type: 'external',
                path: srtPath,
                label: `Archivo: ${path.basename(srtPath)}`
            });
        });

        subtitleStreams.forEach(stream => {
            const lang = stream.tags?.language || 'unk';
            const title = stream.tags?.title || `Pista ${stream.index}`;
            // Filtramos pistas que son solo imÃ¡genes (comÃºn en Blu-rays)
            if (stream.codec_name !== 'hdmv_pgs_subtitle' && stream.codec_name !== 'dvd_subtitle') {
                choices.push({
                    type: 'embedded',
                    index: stream.index,
                    label: `Incrustado: ${title} (${lang.toUpperCase()})`
                });
            }
        });

        if (choices.length === 0) {
            return res.json({ status: 'not_found', message: 'No se encontraron subtÃ­tulos externos ni pistas incrustadas compatibles.' });
        }

        if (req.body.isRescan !== true && choices.length === 1) {
             const choice = choices[0];
             if (choice.type === 'embedded') {
                const videoBaseName = path.basename(videoFilePath, path.extname(videoFilePath));
                const outputSrtPath = path.join(path.dirname(videoFilePath), `${videoBaseName}.srt`);

                const streamIndex = Number(choice.index);
                if (!Number.isInteger(streamIndex) || streamIndex < 0) {
                    return res.status(400).json({ error: 'Índice de pista no válido.' });
                }
                console.log(`[Sub-Assistant] Extrayendo automÃ¡ticamente a: ${outputSrtPath}`);
                await executeCommand('ffmpeg', ['-y', '-i', videoFilePath, '-map', `0:${streamIndex}`, outputSrtPath]);

                return res.json({ status: 'auto_extracted' });
             } else {
                return res.json({ status: 'srt_found_ready' });
             }
        }

        return res.json({ status: 'selection_required', choices: choices });

    } catch (error) {
        // --- MEJORA: Loguear el stack completo del error ---
        console.error("[Sub-Assistant] Error en el proceso:", error.stack || error);
        res.status(500).json({ status: 'error', message: 'Error interno del servidor al procesar subtÃ­tulos.' });
    }
});


/**
 * Endpoint para procesar la elecciÃ³n del usuario y crear el .srt definitivo.
 */
app.post('/api/select-subtitle-source', async (req, res) => {
    const { media_details, choice } = req.body;
    if (!media_details || !choice) {
        return res.status(400).json({ error: 'Faltan parÃ¡metros.' });
    }

    const config = getUserConfig();
    const searchPaths = [config.seriesPath, config.moviesPath].filter(Boolean);

    try {
        const videoFilePath = findFileSmart(searchPaths, media_details);
        if (!videoFilePath) {
            return res.status(404).json({ error: 'Video no encontrado.' });
        }

        const videoBaseName = path.basename(videoFilePath, path.extname(videoFilePath));
        const finalSrtPath = path.join(path.dirname(videoFilePath), `${videoBaseName}.srt`);

        const streamIndex = Number(choice.index);
        if (choice.type === 'embedded' && (!Number.isInteger(streamIndex) || streamIndex < 0)) {
            return res.status(400).json({ error: 'Índice de pista no válido.' });
        }
        const selectedSource = path.resolve(String(choice.path || ''));
        if (choice.type === 'external' && !findExistingSrtFiles(videoFilePath).map(file => path.resolve(file)).includes(selectedSource)) {
            return res.status(400).json({ error: 'Archivo de subtÃ­tulos no vÃ¡lido.' });
        }
        if (!['embedded', 'external'].includes(choice.type)) {
            return res.status(400).json({ error: 'Fuente de subtÃ­tulos no vÃ¡lida.' });
        }

        // Borramos cualquier .srt principal anterior para evitar conflictos
        if (fs.existsSync(finalSrtPath)) {
            fs.unlinkSync(finalSrtPath);
        }

        if (choice.type === 'embedded') {
            console.log(`[Sub-Assistant] Extrayendo pista seleccionada a: ${finalSrtPath}`);
            await executeCommand('ffmpeg', ['-y', '-i', videoFilePath, '-map', `0:${streamIndex}`, finalSrtPath]);
        } else if (choice.type === 'external') {
            console.log(`[Sub-Assistant] Estableciendo archivo externo como principal: ${choice.path}`);
            fs.copyFileSync(selectedSource, finalSrtPath);
        }

        res.json({ success: true, message: 'SubtÃ­tulo creado con Ã©xito.' });

    } catch (error) {
        console.error("[Sub-Assistant] Error al seleccionar la fuente:", error);
        res.status(500).json({ error: 'No se pudo crear el archivo de subtÃ­tulos.' });
    }
});

// --- ENDPOINTS DE ESTADO DE PALABRAS SIMPLIFICADOS ---
app.get('/api/word-status/:word', (req, res) => {
    try {
        const lemma = vocabService.getLemma(req.params.word.toLowerCase());
        const row = wordStatusDb.prepare('SELECT status FROM word_status WHERE lemma = ?').get(lemma);
        // Si no estÃ¡ en la DB, su estado implÃ­cito es 'system' (dejar que el sistema decida)
        res.json({ status: row ? row.status : 'system' });
    } catch (e) {
        res.status(500).json({ error: 'Error de base de datos' });
    }
});

app.post('/api/word-status', (req, res) => {
    const { word, status } = req.body;

    if (!word || !['hard', 'known', 'system'].includes(status)) {
        return res.status(400).json({ error: 'ParÃ¡metros invÃ¡lidos' });
    }
    try {
        const lemma = vocabService.getLemma(word.toLowerCase());
        if (status === 'system') {
            wordStatusDb.prepare('DELETE FROM word_status WHERE lemma = ?').run(lemma);
        } else {
            wordStatusDb.prepare(`
                INSERT INTO word_status (lemma, status) VALUES (?, ?)
                ON CONFLICT(lemma) DO UPDATE SET status = excluded.status;
            `).run(lemma, status);
        }

        vocabService.updateWordInCache(lemma, status); // Actualiza la cachÃ© inmediatamente

        res.json({ success: true, lemma, status });
    } catch (e) {
        res.status(500).json({ error: 'Error de base de datos' });
    }
});

app.get('/api/config', (req, res) => {
    res.json(getUserConfig());
});

app.post('/api/config', (req, res) => {
    // Leemos TODAS las propiedades que el frontend nos envÃ­a, incluyendo ankiTags
    const {
        seriesPath,
        moviesPath,
        ankiPath,
        ankiDeckName,
        ankiModelName,
        ankiProfilePath,
        enableAnkiMorphs,
        ankiTags // <-- Nueva propiedad
    } = req.body;

    try {
        // Creamos un nuevo objeto de configuraciÃ³n con TODAS las propiedades
        const newConfig = {
            seriesPath,
            moviesPath,
            ankiPath,
            ankiDeckName,
            ankiModelName,
            ankiProfilePath,
            enableAnkiMorphs,
            ankiTags // <-- Nos aseguramos de incluirla
        };

        // Escribimos el objeto completo en el archivo
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(newConfig, null, 2));
        console.log("âœ… ConfiguraciÃ³n guardada en user_config.json:", newConfig);
        res.json({ success: true, message: 'ConfiguraciÃ³n guardada.' });

    } catch (error) {
        console.error("ðŸš¨ Error al guardar la configuraciÃ³n:", error);
        res.status(500).json({ error: 'No se pudo guardar la configuraciÃ³n.' });
    }
});

app.get('/api/easy-words', (req, res) => res.json(vocabService.getEasyWordsSet()));
app.get('/api/vocab-test-data', (req, res) => { try { res.json(vocabService.getVocabForTest()); } catch (error) { res.status(500).json({ error: 'Error interno del servidor.' }); }});
app.post('/api/analyze-vocabulary', (req, res) => res.json({ analysisResults: req.body.lines.map(line => vocabService.analyzeLine(line, req.body.studentLevel)) }));
app.get('/api/mined-sentences', (req, res) => { const { mediaTitle } = req.query; try { const stmt = miningDb.prepare('SELECT source_timestamp FROM sentences WHERE source_media = ?'); const mined = stmt.all(mediaTitle).map(s => s.source_timestamp); res.json(mined); } catch (error) { res.status(500).json({ error: 'Error de base de datos.' }); } });
app.get('/api/mined-words', (req, res) => {
    try {
        const minedWords = wordStatusDb.prepare("SELECT lemma FROM word_status WHERE status = 'mined'").all();
        const wordsArray = minedWords.map(row => row.lemma).filter(Boolean);
        res.json(wordsArray);
    } catch (error) {
        console.error("Error obteniendo palabras minadas:", error);
        res.status(500).json({ error: 'Error de base de datos.' });
    }
});
app.post('/api/get-subtitles', (req, res) => { const config = getUserConfig(); const searchPaths = [config.seriesPath, config.moviesPath].filter(Boolean); const videoFilePath = findFileSmart(searchPaths, req.body.media_details); if (!videoFilePath) return res.status(404).json({ error: `Video no encontrado.` }); const subtitleContent = findSubtitleForVideo(videoFilePath); if (!subtitleContent) return res.status(404).json({ error: `SubtÃ­tulos no encontrados.` }); res.setHeader('Content-Type', 'text/plain; charset=utf-8').send(subtitleContent); });
app.post('/api/process-video-subtitles', async (req, res) => { const { lines, studentLevel } = req.body; try { const analysisResults = lines.map(line => vocabService.analyzeLine(line, studentLevel)); const translationResponse = await axios.post('http://localhost:5001/translate', { texts: lines }); res.json({ analysisResults: analysisResults, translations: translationResponse.data.translations }); } catch (error) { res.status(500).json({ error: 'FallÃ³ el procesamiento del lote.' }); } });
app.post('/api/translate', async (req, res) => { try { const response = await axios.post('http://localhost:5001/translate', { texts: req.body.texts }); res.json(response.data); } catch (error) { res.status(500).json({ error: 'El microservicio de traducciÃ³n fallÃ³.' }); } });
app.get('/api/dictionary/:word', async (req, res) => { const word = req.params.word; const getDefinitions = async () => { try { const response = await axios.get(`https://api.dictionaryapi.dev/api/v2/entries/en/${word}`); const data = response.data[0]; const phonetic = data.phonetics.find(p => p.text && p.audio) || data.phonetics.find(p => p.text); return { word: data.word, phonetic: phonetic?.text, audioUrl: phonetic?.audio, meanings: data.meanings.map(m => ({ partOfSpeech: m.partOfSpeech, definitions: m.definitions.map(d => ({ definition: d.definition, example: d.example || '' })).slice(0, 3) })) }; } catch (e) { return null; } }; const getReversoExamples = async () => { try { const response = await axios.post('http://localhost:5002/scrape-reverso', { word }); return response.data.examples || []; } catch (e) { return []; } }; const [definitions, reverso] = await Promise.all([getDefinitions(), getReversoExamples()]); if (!definitions && !reverso.length) return res.status(404).json({ error: 'Palabra no encontrada.' }); res.json({ definitions, reverso }); });

app.post('/api/sentences', (req, res) => {
    enqueueCard(req.body);
    processCardQueue();
    res.status(202).json({ message: "Solicitud de creaciÃ³n de tarjeta aceptada." });
});

app.post('/api/create-merged-card', (req, res) => {
    enqueueCard({ ...req.body, isMerged: true });
    processCardQueue();
    res.status(202).json({ message: "Solicitud de creaciÃ³n de tarjeta fusionada aceptada." });
});

// Reemplaza el endpoint /api/mine-text
app.post('/api/mine-text', (req, res) => {
    const { target, context, sourceUrl, sourceTitle, deckName, tags } = req.body;
    if (!target || !context) {
        return res.status(400).json({ error: 'Faltan target y context.' });
    }

    const cardData = {
        cardType: 'text',
        target_words: [target],
        content: context,
        sourceUrl: sourceUrl,
        sourceTitle: sourceTitle,
        deckName: deckName,
        tags: tags
    };

    enqueueCard(cardData);
    processCardQueue();
    res.status(202).json({ message: "Solicitud de minado de texto aceptada." });
});

const server = app.listen(PORT, '127.0.0.1', async () => {
    try {
        await vocabService.loadDatabases(wordStatusDbPath, getUserConfig); // <-- Pasamos la funciÃ³n de config
        console.log("âœ… vocabService cargado exitosamente.");
        console.log(`ðŸš€ SERVIDOR FUSIONADO escuchando en http://127.0.0.1:${PORT}`);
    } catch (error) {
        console.error("ðŸš¨ FALLO CRÃTICO AL CARGAR vocabService:", error);
        server.close(() => { process.exit(1); });
    }
});

setInterval(() => {}, 1 << 30);
