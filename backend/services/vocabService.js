// backend/services/vocabService.js (v8 - Usando la columna 'lemma')

const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const lemmatizer = require('wink-lemmatizer');
const Database = require('better-sqlite3');

const basePath = path.join(__dirname, '..');
const userFilesPath = path.join(basePath, 'database', 'user_files');
const CEFR_ORDER = { 'a1': 1, 'a2': 2, 'b1': 3, 'b2': 4, 'c1': 5, 'c2': 6, 'c2+': 7 };

let vocabDb = {};
let easyWords = new Set();
let knownManualWords = new Set();
let hardManualWords = new Set();
let minedWords = new Set();
let minedPhrases = new Set(); // <-- AÑADE ESTA LÍNEA
let knownAnkiMorphsWords = new Set();
let isLoaded = false;
let currentWordStatusDbPath = '';
let getConfig = () => ({}); // Placeholder para la función de configuración

function getLemma(word) {
    const verbLemma = lemmatizer.verb(word);
    if (verbLemma !== word) return verbLemma;
    const nounLemma = lemmatizer.noun(word);
    if (nounLemma !== word) return nounLemma;
    const adjLemma = lemmatizer.adjective(word);
    return adjLemma;
}
function getLevelValue(levelStr) { return CEFR_ORDER[String(levelStr).toLowerCase()] || 0; }
function reloadWordStatusDb() {
    if (!currentWordStatusDbPath || !fs.existsSync(currentWordStatusDbPath)) return;

    console.log('[vocabService] Recargando estado manual de palabras...');
    const db = new Database(currentWordStatusDbPath);
    const manualWords = db.prepare("SELECT lemma, status FROM word_status").all();

    knownManualWords = new Set();
    hardManualWords = new Set();
    minedWords = new Set();
    minedPhrases = new Set(); // <-- AÑADE ESTA LÍNEA para limpiar la caché

    manualWords.forEach(row => {
        if (row.status === 'known') knownManualWords.add(row.lemma);
        else if (row.status === 'hard') hardManualWords.add(row.lemma);
        else if (row.status === 'mined') {
            // --- CORRECCIÓN ---
            if (row.lemma.includes(' ')) {
                minedPhrases.add(row.lemma);
            } else {
                minedWords.add(row.lemma);
            }
        }
    });
    console.log(`[vocabService] Recarga completa: ${minedPhrases.size} frases / ${minedWords.size} palabras minadas (verde).`);
}

function updateWordInCache(lemma, status) {
    // Elimina la palabra de todas las listas para evitar estados conflictivos
    knownManualWords.delete(lemma);
    hardManualWords.delete(lemma);
    minedWords.delete(lemma);

    // Añade la palabra a la lista correcta en la caché
    if (status === 'mined') {
        minedWords.add(lemma);
    } else if (status === 'known') {
        knownManualWords.add(lemma);
    } else if (status === 'hard') {
        hardManualWords.add(lemma);
    }
    // Si el estado es 'system' (o cualquier otro), simplemente se elimina de las listas, que es lo correcto.
}

// --- AÑADE ESTA NUEVA FUNCIÓN ---
function updatePhraseInCache(phrase, status) {
    if (status === 'mined') {
        minedPhrases.add(phrase.toLowerCase());
    }
}
// --- FIN ---

async function loadDatabases(wordStatusDbPath, getUserConfigFunc) {
    if (isLoaded) return;
    currentWordStatusDbPath = wordStatusDbPath;
    getConfig = getUserConfigFunc;
    console.log("📚 Cargando bases de datos de vocabulario (modo HÍBRIDO TOTAL)...");

    try {
        const easyWordsPath = path.join(userFilesPath, 'EasyWords.txt');
        easyWords = new Set(fs.readFileSync(easyWordsPath, 'utf8').split(/\r?\n/).map(l => l.trim().toLowerCase()).filter(Boolean));

        const vocabCsvPath = path.join(userFilesPath, 'vocabulario.csv');
        const vocabStream = fs.createReadStream(vocabCsvPath).pipe(csv());
        for await (const row of vocabStream) {
            const word = row.word?.trim().toLowerCase();
            if (word) vocabDb[word] = { core: row.core_level?.trim().toLowerCase() };
        }

        reloadWordStatusDb();

        const config = getConfig();
        if (config.enableAnkiMorphs && config.ankiProfilePath) {
            const ankiMorphsDbPath = path.join(config.ankiProfilePath, 'ankimorphs.db');
            console.log(`[vocabService] Intentando cargar AnkiMorphs DB desde: ${ankiMorphsDbPath}`);

            if (fs.existsSync(ankiMorphsDbPath)) {
                try {
                    const morphDb = new Database(ankiMorphsDbPath, { readonly: true });

                    // --- CORRECCIÓN FINAL v2 ---
                    // Tabla: 'morphs', Columna: 'lemma'
                    // Lógica: La palabra es conocida si tiene un intervalo de aprendizaje > 0
                    const query = "SELECT lemma FROM morphs WHERE highest_lemma_learning_interval > 0";

                    const morphs = morphDb.prepare(query).all();
                    knownAnkiMorphsWords = new Set(morphs.map(m => m.lemma));
                    // --- FIN DE LA CORRECCIÓN ---

                    console.log(`[vocabService] ✅ ¡Éxito! Cargadas ${knownAnkiMorphsWords.size} palabras conocidas desde AnkiMorphs.`);
                } catch (e) {
                    console.error("[vocabService] 🚨 Error al leer la base de datos de AnkiMorphs:", e.message);
                    knownAnkiMorphsWords = new Set();
                }
            } else {
                console.warn("[vocabService] ⚠️ La base de datos de AnkiMorphs (ankimorphs.db) no fue encontrada en la ruta especificada.");
            }
        } else {
            console.log("[vocabService] La integración con AnkiMorphs no está habilitada o la ruta no está configurada.");
        }

        isLoaded = true;
        console.log(`✅ Contenido de DB cargado: ${Object.keys(vocabDb).length} palabras CEFR.`);
    } catch (error) {
        console.error("🚨 ERROR FATAL AL CARGAR LAS BASES DE DATOS:", error);
        throw error;
    }
}

function analyzeLine(text, studentLevel = 'B1') {
    if (!isLoaded) throw new Error("Las bases de datos no están cargadas.");

    // NO recargamos la DB aquí, confiamos en la caché en memoria que se actualiza al minar.

    let analysis = {
        mined: [], // AHORA PUEDE CONTENER PALABRAS O FRASES
        difficult: [],
        learning: []
    };

    // --- AÑADE ESTE BLOQUE AL PRINCIPIO DE analyzeLine, ANTES DEL forEach ---
    const textLower = text.toLowerCase();
    minedPhrases.forEach(phrase => {
        if (textLower.includes(phrase)) {
            analysis.mined.push(phrase);
        }
    });
    // --- FIN ---

    const uniqueWordsInLine = new Set(text.match(/\b[a-zA-Z'-]+\b/g) || []);

    uniqueWordsInLine.forEach((word) => {
        const cleanWord = word.replace(/['-]/g, '');
        if (cleanWord.length <= 1) return;

        const lemma = getLemma(cleanWord.toLowerCase());
        if (easyWords.has(lemma)) return;

        // --- JERARQUÍA CORREGIDA Y DEFINITIVA ---

        // FILTRO 1 (Máxima Prioridad): ¿Ya la dominas en Anki o manualmente? IGNORAR.
        if (knownAnkiMorphsWords.has(lemma) || knownManualWords.has(lemma)) {
            return; // No se necesita más análisis. La palabra es conocida.
        }

        // FILTRO 2: ¿La has minado (y aún no la dominas en Anki)? Es VERDE.
        if (minedWords.has(lemma) || minedPhrases.has(word.toLowerCase())) {
            if (minedPhrases.has(word.toLowerCase())) {
                analysis.mined.push(word); // Empujar la frase/palabra original
            } else {
                analysis.mined.push(word);
            }
            return;
        }

        // FILTRO 3: ¿La marcaste como difícil para esta sesión? Es AZUL.
        if (hardManualWords.has(lemma)) {
            analysis.learning.push(word);
            return;
        }

        // FILTRO 4: Si no, ¿es difícil según CEFR? Es NARANJA.
        const wordLevels = vocabDb[lemma];
        if (wordLevels) {
            if (getLevelValue(wordLevels.core) > getLevelValue(studentLevel)) {
                analysis.difficult.push(word);
            }
        }
    });

    return analysis;
}

function getVocabForTest() {
    if (!isLoaded) throw new Error("Las bases de datos no están cargadas.");

    const levels = ['A1', 'A2', 'B1', 'B2', 'C1'];
    const vocabByLevel = { 'A1': [], 'A2': [], 'B1': [], 'B2': [], 'C1': [] };

    for (const [word, data] of Object.entries(vocabDb)) {
        const coreLevel = data.core?.toUpperCase();
        if (vocabByLevel[coreLevel]) {
            vocabByLevel[coreLevel].push(word);
        }
    }

    const tiers = levels.map(level => {
        const wordsOfLevel = vocabByLevel[level];
        const shuffled = wordsOfLevel.sort(() => 0.5 - Math.random());
        return {
            level: level,
            words: shuffled.slice(0, 9)
        };
    });

    const exampleText = `Call me Ishmael.
Some years ago—never mind how long precisely—having little or no money in my purse, and nothing particular to interest me on shore, I thought I would sail about a little and see the watery part of the world.

It is a way I have of driving off the spleen and regulating the circulation. Whenever I find myself growing grim about the mouth; whenever it is a damp, drizz-ly November in my soul; I account it high time to get to sea as soon as I can. This is my substitute for pistol and ball.

In a quiet corner of an old library, there existed a peculiar book bound in dark leather. It had no title. Legend said it contained a single, unfinished story, and that it chose its own reader to complete the tale.`;

    // --- LÓGICA CORREGIDA PARA LOS SALTOS DE PÁRRAFO ---
    const exampleParagraphs = exampleText.split('\n\n'); // Separa por saltos de línea dobles
    const processedExampleHTML = exampleParagraphs.map(paragraph => {
        // Por cada párrafo, crea un div que contendrá las palabras
        const exampleWords = paragraph.split(/(\s+)/);
        const spans = exampleWords.map(word => {
            if (word.trim() === '') return word; // Mantiene espacios
            const cleanWord = word.replace(/[.,!?()"']/g, '').toLowerCase();
            const lemma = getLemma(cleanWord);
            const level = vocabDb[lemma]?.core || 'c2+';
            return `<span data-level="${level}">${word}</span>`;
        }).join('');
        // Envuelve cada párrafo en un <p> para darle su propio bloque y espaciado
        return `<p>${spans}</p>`;
    }).join('');

    return {
        tiers: tiers,
        exampleHTML: processedExampleHTML
    };
}

function getEasyWordsSet() {
    if (!isLoaded) return [];
    return Array.from(easyWords);
}

module.exports = {
    loadDatabases,
    analyzeLine,
    getLemma,
    reloadWordStatusDb,
    updateWordInCache,
    updatePhraseInCache, // <-- AÑADE ESTA LÍNEA
    getVocabForTest,
    getEasyWordsSet
};
