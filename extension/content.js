const isJellyfinPage = window.location.host.includes('jellyfin') || window.location.port === '8096';

if (isJellyfinPage) {
    (async () => {
        const { jfm_isEnabled } = await chrome.storage.local.get(['jfm_isEnabled']);

        if (jfm_isEnabled === false) {
            console.log("Jellyfin Miner está desactivado. No se inyectará la UI ni el CSS.");
            return;
        }

        // --- NUEVO CÓDIGO PARA INYECTAR CSS ---
        // Inyecta el CSS solo si la extensión está activada
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.type = 'text/css';
        link.href = chrome.runtime.getURL('jm_style.css');
        (document.head || document.documentElement).appendChild(link);
        // --- FIN DEL NUEVO CÓDIGO ---

        // El resto de tu código de content.js va debajo
        console.log("🚀 Jellyfin Sentence Miner vFINAL-FIX activado!");

        // --- VARIABLES GLOBALES DE ESTADO ---
        let uiInjected = false;
        let serverIp = '127.0.0.1';
        let lastActiveCueIndex = -1;
        let lastKnownMediaDetails = { fullTitle: "Unknown Media", series: null, episode: null };
        let currentView = 'subtitles';
        let currentVideoWordAnalysis = null;
        let easyWordsList = new Set();
        let allCuesCache = [];
        let starredCues = new Set();
        let minedSentencesCache = new Set();
        let translationCache = {};
        let isTranslationRevealed = false;
        let translationQueue = [];
        let isAnalyzingSubtitles = false;
        let currentProcessId = null;
        let manuallyMarkedWords = new Set();
        let isCtrlPressed = false;
        let wordCursorIndex = -1;
        let currentWordSpans = [];
        let temporaryLearningWords = new Set();
        // --- INICIO DE NUEVAS VARIABLES (SIMPLIFICADO) ---
        let temporaryWordGroupIds = new Set(); // Un único Set para guardar los IDs de las palabras agrupadas
        let minedWordGroups = []; // <-- VUELVE A AÑADIR ESTA LÍNEA
        // --- FIN DE NUEVAS VARIABLES ---
        let isSettingsModalOpen = false;
        let subtitleAssistantActive = false;
        let nativeSubsDisabled = false;

        // --- DICCIONARIO Y RESALTADO ---
        let dictionaryPopup = null;
        let wordCache = {};
        let currentPopupWord = '';
        let currentlyHighlightedSpan = null;
        let dictionaryPausedVideo = false;

        // --- IDENTIFICadores DE PROCESOS PARA LIMPIEZA ---
        let subtitleObserver = null;
        let forceHideIntervalId = null;
        let globalTooltip = null;

        // REEMPLAZA TU setInterval CON ESTE
        setInterval(() => {
            const inVideoPlayer = !!(document.getElementById('videoOsdPage') && document.querySelector('.htmlvideoplayer'));

            if (inVideoPlayer) {
                document.body.classList.add('in-video-player');
                if (!uiInjected) {
                    // Único punto de entrada: solo se llama una vez cuando entramos al reproductor.
                    injectMinerUI();
                }
            } else {
                document.body.classList.remove('in-video-player');
                if (uiInjected) {
                    // Único punto de salida: se llama cuando salimos del reproductor.
                    cleanupMinerUI();
                }
            }
        }, 500);


        // AÑADE ESTA FUNCIÓN COMPLETA
        function forceDisableNativeSubtitlesPreference() {
            try {
                for (const key in localStorage) {
                    // La configuración del usuario se guarda en una clave como "usersettings-..."
                    if (key.startsWith('usersettings-')) {
                        const settings = JSON.parse(localStorage.getItem(key));
                        // Esta es la propiedad que le dice a Jellyfin que active un subtítulo por defecto.
                        // Al ponerla en 'false', lo evitamos.
                        if (settings.PlayDefaultSubtitleTrack !== false) {
                            console.log("Forzando la preferencia de subtítulos nativos a 'Apagado'.");
                            settings.PlayDefaultSubtitleTrack = false;
                            localStorage.setItem(key, JSON.stringify(settings));
                        }
                        break; // Suponemos que solo hay un usuario logueado
                    }
                }
            } catch (e) {
                console.error("No se pudo forzar la preferencia de subtítulos:", e);
            }
        }


        // ====================================================================
        // =================== NUEVO ASISTENTE DE SUBTÍTÍTULOS ==================
        // ====================================================================

    // extension/content.js

    // DENTRO de la función createSubtitleAssistantUI

    function createSubtitleAssistantUI() {
        const overlay = document.createElement('div');
        overlay.id = 'jfm-subtitle-assistant-overlay';
        overlay.innerHTML = `<div class="jfm-sa-content-box" id="jfm-sa-content-box"></div>`;

        // --- ¡AQUÍ ESTÁ LA SOLUCIÓN! ---
        // Añadimos un event listener para el evento 'wheel' (la rueda del ratón).
        overlay.addEventListener('wheel', (event) => {
            // event.stopPropagation() detiene la propagación del evento.
            // Esto significa que el evento 'wheel' se "consume" aquí y no
            // sigue "burbujeando" hacia arriba en el DOM, por lo que nunca
            // llegará al listener del reproductor de video de Jellyfin que
            // controla el volumen.
            event.stopPropagation();
        });
        // --- FIN DE LA SOLUCIÓN ---

        document.body.appendChild(overlay);
        return overlay;
    }

        // REEMPLAZA ESTA FUNCIÓN COMPLETA
        function updateAssistantUI(state, data = {}) {
            const contentBox = document.getElementById('jfm-sa-content-box');
            if (!contentBox) return;

            let html = '';
            switch (state) {
            case 'loading':
                // --- CÓDIGO MODIFICADO ---
                // Reemplazamos el spinner simple por la estructura del anillo de progreso SVG,
                // idéntica a la que ya usas en el panel.
                html = `
                    <div class="jfm-loader-container">
                        <div class="jfm-progress-ring-container">
                            <svg class="jfm-progress-ring" width="60" height="60">
                                <circle stroke="#333" stroke-width="4" fill="transparent" r="26" cx="30" cy="30"/>
                                <circle class="jfm-progress-ring__circle" stroke="var(--active-color)" stroke-width="4" fill="transparent" r="26" cx="30" cy="30"/>
                            </svg>
                        </div>
                        <p class="jfm-sa-message">${data.message || 'Buscando subtítulos...'}</p>
                    </div>`;
                // --- FIN DEL CÓDIGO MODIFICADO ---
                break;
    // extension/content.js

    // DENTRO de la función updateAssistantUI

    // ...
            case 'selection':
                let optionsHtml = '';
                // --- CAMBIO 1: Eliminamos el atributo 'title' de las opciones ---
                data.choices.forEach((choice, index) => {
                    optionsHtml += `<div class="jfm-sa-dropdown-option" data-index="${index}">${choice.label}</div>`;
                });

                html = `
                    <div class="jfm-sa-selection-menu">
                        <span class="jfm-sa-label">Selecciona un subtítulo</span>
                        <div class="jfm-sa-dropdown-container">
                            <!-- CAMBIO 2: Eliminamos el atributo 'title' del botón principal -->
                            <div class="jfm-sa-dropdown-current">
                                <span class="jfm-sa-dropdown-text">Elige una opción...</span>
                                <span class="jfm-sa-dropdown-arrow">▼</span>
                            </div>
                            <div class="jfm-sa-dropdown-options">${optionsHtml}</div>
                        </div>
                    </div>`;
                break;
    // ...
                case 'success':
                    html = `<p class="jfm-sa-message">✅ ¡Listo! ${data.message || 'Disfruta tu minado.'}</p>`;
                    break;
                case 'error':
                     html = `<p class="jfm-sa-message">❌ ${data.message || 'No se encontraron subtítulos compatibles.'}</p>`;
                    break;
            }
            contentBox.innerHTML = html;

            // Si estamos en modo selección, necesitamos añadir los event listeners a las opciones
            if (state === 'selection') {
                const dropdownContainer = contentBox.querySelector('.jfm-sa-dropdown-container');
                const currentButton = contentBox.querySelector('.jfm-sa-dropdown-current');
                const optionsContainer = contentBox.querySelector('.jfm-sa-dropdown-options');

                // Lógica para abrir/cerrar el menú con un clic
                if (currentButton) {
                    currentButton.addEventListener('click', (event) => {
                        event.stopPropagation(); // Evita que el clic cierre el menú inmediatamente
                        dropdownContainer.classList.toggle('is-open');
                    });
                }

                // Lógica para cerrar el menú si se hace clic fuera
                document.getElementById('jfm-subtitle-assistant-overlay').addEventListener('click', () => {
                    dropdownContainer.classList.remove('is-open');
                });

                // Lógica para cada opción individual
                data.choices.forEach((choice, index) => {
                    const optionElement = contentBox.querySelector(`.jfm-sa-dropdown-option[data-index="${index}"]`);
                    if (optionElement) {
                        optionElement.addEventListener('click', (event) => {
                            event.stopPropagation(); // Detiene el clic para que no se propague al overlay y cierre el menú

                            // Actualizamos visualmente el botón principal
                            const currentDisplayText = currentButton.querySelector('.jfm-sa-dropdown-text');
                            if (currentDisplayText) currentDisplayText.textContent = choice.label;
                            // --- CAMBIO 3: Eliminamos esta línea ---

                            // Cerramos el menú
                            dropdownContainer.classList.remove('is-open');

                            // Mostramos el estado de carga
                            updateAssistantUI('loading', { message: 'Creando archivo de subtítulos...' });

                            // Hacemos la llamada al backend (código existente)
                            fetch(`http://${serverIp}:3000/api/select-subtitle-source`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ media_details: lastKnownMediaDetails, choice: choice })
                            })
                            .then(res => res.json())
                            .then(result => {
                                // --- ¡¡¡AQUÍ ESTÁ EL CAMBIO!!! ---
                                // En lugar de mostrar 'success', cerramos el asistente directamente.
                                if (result.success) {
                                    endSubtitleAssistant(true); // <-- LLAMADA DIRECTA, SIN ESPERA
                                } else {
                                    throw new Error(result.error || 'Error desconocido');
                                }
                                // --- FIN DEL CAMBIO ---
                            })
                            .catch(err => {
                                updateAssistantUI('error', { message: `Error al crear el archivo: ${err.message}` });
                                setTimeout(() => endSubtitleAssistant(false), 2500);
                            });
                        });
                    }
                });
            }
        }

        function endSubtitleAssistant(shouldLoadMiner) {
            const overlay = document.getElementById('jfm-subtitle-assistant-overlay');
            if (overlay) {
                overlay.classList.remove('visible');
                setTimeout(() => overlay.remove(), 300);
            }
            subtitleAssistantActive = false;

            if (shouldLoadMiner) {
                // --- ¡¡¡AQUÍ ESTÁ LA SOLUCIÓN!!! ---
                // Después de que el asistente ha hecho su trabajo (como extraer un .srt),
                // volvemos a forzar la preferencia de Jellyfin a "apagado".
                // Esto anula cualquier cambio automático que Jellyfin haya hecho al detectar el nuevo archivo.
                forceDisableNativeSubtitlesPreference();
                // --- FIN DE LA SOLUCIÓN ---

                // Ahora que sabemos que existe un .srt, procedemos con la carga normal.
                setupSubtitleObserver();
            }
        }


        async function ensureSubtitlesAvailable(isRescan = false) {
            if (subtitleAssistantActive) return;
            subtitleAssistantActive = true;

            const overlay = createSubtitleAssistantUI();
            // Forzar un reflow para que la transición de opacidad funcione
            await new Promise(resolve => setTimeout(resolve, 10));
            overlay.classList.add('visible');

            updateAssistantUI('loading', { message: isRescan ? 'Re-escaneando video...' : 'Buscando subtítulos...' });

            try {
                const response = await fetch(`http://${serverIp}:3000/api/find-or-create-subtitles`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ media_details: lastKnownMediaDetails, isRescan })
                });

                if (!response.ok) throw new Error(`El servidor falló: ${response.statusText}`);
                const data = await response.json();

                switch (data.status) {
                    case 'srt_found_ready':
                        console.log("[Sub-Assistant] El servidor confirma que ya hay un .srt. Procediendo a cargar.");
                        endSubtitleAssistant(true);
                        break;
                    case 'auto_extracted':
                        // --- ¡¡¡AQUÍ ESTÁ EL SEGUNDO CAMBIO!!! ---
                        console.log("[Sub-Assistant] Subtítulo extraído automáticamente.");
                        endSubtitleAssistant(true); // <-- LLAMADA DIRECTA, SIN ESPERA
                        // --- FIN DEL SEGUNDO CAMBIO ---
                        break;
                    case 'selection_required':
                        console.log("[Sub-Assistant] Se requiere selección del usuario.");
                        updateAssistantUI('selection', { choices: data.choices });
                        break;
                    case 'not_found':
                         console.log("[Sub-Assistant] No se encontró ningún subtítulo.");
                        updateAssistantUI('error', { message: data.message });
                        setTimeout(() => endSubtitleAssistant(false), 2500);
                        break;
                    default:
                        throw new Error('Respuesta del servidor no reconocida.');
                }

            } catch (error) {
                console.error("[Sub-Assistant] Error en el proceso:", error);
                updateAssistantUI('error', { message: 'Error de conexión con el backend.' });
                setTimeout(() => endSubtitleAssistant(false), 2500);
            }
        }

        // --- INYECCIÓN Y LIMPIEZA DE UI ---
        function injectMinerUI() {
            if (uiInjected) return;
            uiInjected = true;
            console.log("Inyectando UI y iniciando ciclo de video...");

            forceDisableNativeSubtitlesPreference();

            fetch(`http://${serverIp}:3000/api/easy-words`)
                .then(res => res.json())
                .then(data => { easyWordsList = new Set(data); console.log(`✅ ${easyWordsList.size} palabras de EasyWords cargadas.`); })
                .catch(err => console.error("No se pudo cargar la lista de EasyWords:", err));

            const notificationContainer = document.createElement('div');
            notificationContainer.id = 'jfm-notification-container';
            document.body.appendChild(notificationContainer);

            const panel = createPanelElement();
            const toggleButton = createToggleButton();
            document.body.appendChild(toggleButton);
            document.body.appendChild(panel);

            const greenBar = document.createElement('div');
            greenBar.id = 'jellyfin-green-bar';
            const subtitleWrapper = document.createElement('div');
            subtitleWrapper.id = 'jfm-subtitle-wrapper';
            const subtitleDisplay = document.createElement('div');
            subtitleDisplay.id = 'jfm-active-subtitle-display';
            const cardIcon = document.createElement('img');
            cardIcon.id = 'jfm-create-card-icon';
            cardIcon.title = 'Crear tarjeta Anki';
            cardIcon.src = chrome.runtime.getURL('icons/crear_tarjeta_icono.png');

            const menuBtn = document.createElement('div');
            menuBtn.id = 'jfm-line-menu-btn';
            menuBtn.title = 'Más opciones';
            menuBtn.innerHTML = '⋮';

            const mainSubtitleLine = document.createElement('div');
            mainSubtitleLine.className = 'jfm-main-subtitle-line';
            mainSubtitleLine.appendChild(subtitleDisplay);
            mainSubtitleLine.appendChild(cardIcon);
            mainSubtitleLine.appendChild(menuBtn);

            subtitleWrapper.appendChild(mainSubtitleLine);
            greenBar.appendChild(subtitleWrapper);
            document.body.appendChild(greenBar);

            const openPanel = () => { panel.classList.add('visible'); document.body.classList.add('lln-panel-visible'); forceUpdateActiveSubtitleLine(true); };
            const closePanel = () => { panel.classList.remove('visible'); document.body.classList.remove('lln-panel-visible'); };
            toggleButton.addEventListener('click', openPanel);
            panel.querySelector('#jfm-close-btn').addEventListener('click', closePanel);
            panel.querySelector('#jfm-tab-subs').addEventListener('click', () => switchView('subtitles'));
            panel.querySelector('#jfm-tab-words').addEventListener('click', () => switchView('words'));
            createAndInjectSettingsModal();
            const settingsOverlay = document.getElementById('jfm-settings-overlay');
            panel.querySelector('#jfm-settings-btn').addEventListener('click', () => {
                pauseVideoForSettings();
                renderSettingsContent();
                settingsOverlay.classList.add('visible');
                isSettingsModalOpen = true;
            });
            const closeModal = () => {
                saveSettings();
                settingsOverlay.classList.remove('visible');
                isSettingsModalOpen = false;
            };
            settingsOverlay.querySelector('.jfm-settings-close-btn').addEventListener('click', closeModal);
            settingsOverlay.addEventListener('click', (e) => {
                if (e.target.id === 'jfm-settings-overlay') {
                    closeModal();
                }
            });
            panel.addEventListener('wheel', (event) => event.stopPropagation());
            const contextMenu = document.createElement('div');
            contextMenu.id = 'jfm-context-menu';
            document.body.appendChild(contextMenu);
            document.body.addEventListener('click', (e) => {
                if (!contextMenu.contains(e.target) && !e.target.closest('.jfm-cue-actions-btn')) {
                    closeContextMenu();
                }
            });
            contextMenu.addEventListener('click', handleContextMenuAction);
            const popup = document.createElement('div');
            popup.id = 'jfm-dictionary-popup';
            popup.innerHTML = `
        <div id="jfm-dict-container">
            <div class="jfm-dict-button-bar">
                <button class="jfm-dict-button active" data-view="df">DF</button>
                <button class="jfm-dict-button" data-view="re">Re</button>
                <div class="jfm-dict-external-link">
                    <button class="jfm-dict-button" data-link="ca">Ca</button>
                    <button class="jfm-dict-button" data-link="wr">Wr</button>
                    <button class="jfm-dict-button" data-link="mw">Mw</button>
                </div>
            </div>
            <div id="jfm-dict-view-stack">
                <div id="jfm-dict-view-df" class="jfm-dict-view active"></div>
                <div id="jfm-dict-view-re" class="jfm-dict-view"></div>
            </div>
            <div id="jfm-dict-status-bar">
                <button class="jfm-status-button" data-status="known" title="Ya conozco esta palabra (No volver a resaltar)">
                    <svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"></path></svg>
                </button>
                <button class="jfm-status-button" data-status="hard" title="Marcar como difícil (Resaltar siempre en naranja)">
                    <svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-1-13h2v6h-2zm0 8h2v2h-2z"></path></svg>
                </button>
            </div>
        </div>
    `;
            document.body.appendChild(popup);
            dictionaryPopup = popup;
            document.addEventListener('mousedown', (e) => {
                if (dictionaryPopup && !dictionaryPopup.contains(e.target) && !e.target.closest('.jfm-clickable-word, #jfm-words-view-container span')) hideDictionaryPopup();
                const lineMenuPopup = document.getElementById('jfm-line-menu-popup');
                if (lineMenuPopup && !lineMenuPopup.contains(e.target) && !e.target.closest('#jfm-line-menu-btn')) closeLineMenuPopup();
                if (wordCursorIndex > -1 && !e.target.closest('.jfm-clickable-word')) { if (currentWordSpans[wordCursorIndex]) { currentWordSpans[wordCursorIndex].classList.remove('keyboard-selected'); } wordCursorIndex = -1; }
            });
            dictionaryPopup.addEventListener('click', handlePopupClick);
            dictionaryPopup.addEventListener('wheel', (e) => e.stopPropagation());
            const lineMenuPopup = document.createElement('div');
            lineMenuPopup.id = 'jfm-line-menu-popup';
            lineMenuPopup.innerHTML = `<div class="jfm-line-menu-item" data-action="copy-line">Copiar</div>`;
            document.body.appendChild(lineMenuPopup);
            menuBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (lineMenuPopup.style.display === 'block') {
                    closeLineMenuPopup();
                    return;
                }
                closeContextMenu();
                pauseVideoForActionMenu();
                const rect = menuBtn.getBoundingClientRect();
                lineMenuPopup.style.display = 'block';
                updateActionMenuOpenState();
                const menuRect = lineMenuPopup.getBoundingClientRect();
                lineMenuPopup.style.left = `${rect.left + (rect.width / 2) - (menuRect.width / 2)}px`;
                lineMenuPopup.style.top = `${rect.top - menuRect.height - 5}px`;
            });
            lineMenuPopup.addEventListener('click', (e) => {
                if (e.target.dataset.action === 'copy-line' && lastActiveCueIndex !== -1) {
                    navigator.clipboard.writeText(allCuesCache[lastActiveCueIndex].text).then(() => showNotification('¡Diálogo copiado!', 'success')).catch(() => showNotification('Error al copiar.', 'error'));
                }
                closeLineMenuPopup();
            });

            const unifiedClickListener = (e, source = 'subtitles') => {
                // Handle clicks on words in subtitle lines (either in panel or bottom bar)
                const subtitleWordSpan = e.target.closest('.jfm-clickable-word');
                if (subtitleWordSpan) {
                    e.stopPropagation();
                    if (isCtrlPressed) {
                        handleWordGrouping(subtitleWordSpan);
                        return;
                    }

                    let wordOrPhrase = '';
                    if (subtitleWordSpan.classList.contains('group-learning') || subtitleWordSpan.classList.contains('group-mined')) {
                        const groupSpans = [];
                        let current = subtitleWordSpan;
                        while (current && (current.classList.contains('group-learning') || current.classList.contains('group-mined'))) {
                            groupSpans.unshift(current);
                            current = current.previousElementSibling;
                        }
                        current = subtitleWordSpan.nextElementSibling;
                        while (current && (current.classList.contains('group-learning') || current.classList.contains('group-mined'))) {
                            groupSpans.push(current);
                            current = current.nextElementSibling;
                        }
                        wordOrPhrase = groupSpans.map(s => s.textContent).join(' ').trim();
                    } else {
                        wordOrPhrase = subtitleWordSpan.textContent.trim().replace(/[\u200B-\u200D\uFEFF]/g, '');
                    }

                    if (wordOrPhrase) {
                        if (dictionaryPopup.style.display !== 'none' && wordOrPhrase.toLowerCase() === currentPopupWord) {
                            hideDictionaryPopup();
                            return;
                        }
                        if (currentlyHighlightedSpan) currentlyHighlightedSpan.classList.remove('highlighted-word');
                        subtitleWordSpan.classList.add('highlighted-word');
                        currentlyHighlightedSpan = subtitleWordSpan;
                        const rect = subtitleWordSpan.getBoundingClientRect();
                        showDictionaryPopup(wordOrPhrase.toLowerCase(), rect, source);
                    }
                    return;
                }

                // Handle clicks on words in the "Words" tab view
                const wordViewSpan = e.target.closest('#jfm-words-view-container span');
                if (wordViewSpan) {
                     if (isCtrlPressed) return; // No grouping in words view
                    e.stopPropagation();

                    const wordText = wordViewSpan.textContent.trim();
                    if (!wordText) return;

                    if (dictionaryPopup.style.display !== 'none' && wordText.toLowerCase() === currentPopupWord) {
                        hideDictionaryPopup();
                        return;
                    }

                    if (currentlyHighlightedSpan) currentlyHighlightedSpan.classList.remove('highlighted-word');
                    wordViewSpan.classList.add('highlighted-word');
                    currentlyHighlightedSpan = wordViewSpan;

                    const rect = wordViewSpan.getBoundingClientRect();
                    showDictionaryPopup(wordText.toLowerCase(), rect, 'panel');
                }
            };

            // --- INICIO DEL BLOQUE DE CLICS DEL PANEL (VERSIÓN FINAL) ---
            const panelContent = document.getElementById('jfm-panel-content');
            if (panelContent) {
                panelContent.addEventListener('mousedown', (e) => {
                    // 1. Condición más específica: el clic debe estar en un SPAN dentro de un .word-block
                    // O en una palabra resaltada dentro del panel de subtítulos.
                    const wordSpan = e.target.closest('.lln-sub-text span, #jfm-words-view-container .word-block span');

                    // 2. Si no es una palabra válida O estamos agrupando, salimos.
                    if (!wordSpan || isCtrlPressed) return;

                    // 3. Ignorar clics en los bloques vacíos
                    if (wordSpan.parentElement.classList.contains('empty')) return;

                    e.stopPropagation();

                    const wordText = wordSpan.textContent.trim();
                    if (!wordText) return;

                    // 4. Lógica de resaltado visual (highlight)
                    if (currentlyHighlightedSpan) currentlyHighlightedSpan.classList.remove('highlighted-word');
                    wordSpan.classList.add('highlighted-word');
                    currentlyHighlightedSpan = wordSpan;

                    // 5. Lógica del diccionario
                    if (dictionaryPopup.style.display !== 'none' && wordText.toLowerCase() === currentPopupWord) {
                        hideDictionaryPopup();
                        return;
                    }

                    const rect = wordSpan.getBoundingClientRect();
                    showDictionaryPopup(wordText.toLowerCase(), rect, 'panel');
                });
            }
            // --- FIN DEL BLOQUE DE CLICS DEL PANEL ---
            document.getElementById('jfm-active-subtitle-display').addEventListener('mousedown', (e) => unifiedClickListener(e, 'subtitles'));

            setupPanelEventListeners();
            setupKeyboardShortcuts();
            setupPopupWorkaround();

            // --- LÓGICA DE "VIGILANTE" CORREGIDA ---
            function waitForTitleAndStart(attempts = 0) {
                if (attempts >= 20) { // Aumentamos a 10 segundos por si acaso
                    console.error("No se pudo capturar un título de video válido después de 10 segundos. Proceso abortado.");
                    return;
                }

                const titleElement = document.querySelector(".videoOsdTitle h3, .headerLeft h3");

                if (titleElement && titleElement.textContent && titleElement.textContent.trim() !== "") {
                    const fullTitle = titleElement.textContent.replace(/\s+/g, ' ').trim();
                    const genericTitles = ['películas', 'series', 'home', 'inicio', 'movies', 'tv shows'];

                    if (!genericTitles.includes(fullTitle.toLowerCase())) {
                        console.log(`Título del video capturado (intento ${attempts + 1}): "${fullTitle}"`);

                        const seriesMatch = fullTitle.match(/(.*?)\s*-\s*([Ss][0-9]+:[Ee][0-9]+.*)/);
                        if (seriesMatch) {
                            lastKnownMediaDetails = { fullTitle, series: seriesMatch[1].trim(), episode: seriesMatch[2].trim() };
                        } else {
                            lastKnownMediaDetails = { fullTitle, series: fullTitle, episode: null };
                        }
                        ensureSubtitlesAvailable(false);
                    } else {
                        console.warn(`Intento ${attempts + 1}: Título genérico "${fullTitle}" encontrado, reintentando en 500ms...`);
                        setTimeout(() => waitForTitleAndStart(attempts + 1), 500);
                    }
                } else {
                    console.warn(`Intento ${attempts + 1}: Título no encontrado, reintentando en 500ms...`);
                    setTimeout(() => waitForTitleAndStart(attempts + 1), 500);
                }
            }
            waitForTitleAndStart();
        }


        function cleanupMinerUI() {
            console.log("Limpiando UI y reseteando estado...");

            if (subtitleObserver) { subtitleObserver.disconnect(); subtitleObserver = null; }
            if (forceHideIntervalId) { clearInterval(forceHideIntervalId); forceHideIntervalId = null; }

            ['jfm-side-panel', 'jfm-toggle-button', 'jellyfin-green-bar',
             'jfm-notification-container', 'jfm-context-menu', 'jfm-settings-overlay',
             'jfm-dictionary-popup', 'jfm-line-menu-popup',
             'jfm-subtitle-assistant-overlay'
            ].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.remove();
            });

            document.body.classList.remove('lln-panel-visible');
            document.body.classList.remove('jfm-dictionary-open');
            document.body.classList.remove('jfm-action-menu-open');

            uiInjected = false;
            currentView = 'subtitles';
            currentVideoWordAnalysis = null;
            allCuesCache = [];
            lastActiveCueIndex = -1;
            starredCues = new Set();
            minedSentencesCache = new Set();
            translationCache = {};
            isAnalyzingSubtitles = false;
            subtitleAssistantActive = false;
            lastKnownMediaDetails = { fullTitle: "Unknown Media", series: null, episode: null };
            easyWordsList = new Set();
            translationQueue = [];
            temporaryLearningWords = new Set();
            temporaryWordGroupIds = new Set();
            dictionaryPausedVideo = false;
            minedWordGroups = []; // <-- VUELVE A AÑADIR ESTA LÍNEA

            console.log("Limpieza completa. Listo para el próximo video.");
        }

        function toggleFloatingMode() { document.body.classList.toggle('jfm-fullscreen-active');}
        function switchView(viewName) { if (currentView === viewName && viewName !== 'subtitles') return; currentView = viewName; const panelContent = document.getElementById('jfm-panel-content'); const tabs = document.querySelectorAll('.lln-vv-tab-title'); tabs.forEach(t => t.classList.remove('active')); if (viewName === 'subtitles') { document.getElementById('jfm-tab-subs').classList.add('active'); if (currentVideoWordAnalysis) { populateSubtitlePanel(allCuesCache, currentVideoWordAnalysis.rawResults); forceUpdateActiveSubtitleLine(true); } else { panelContent.innerHTML = '<div id="jfm-subs-container" class="lln-vertical-view-subs"></div>'; } } else if (viewName === 'words') { document.getElementById('jfm-tab-words').classList.add('active'); loadWordsView(); } }
        async function processSubtitlesInBatches(allLinesText, studentLevel, processId) { const BATCH_SIZE = 25; const totalBatches = Math.ceil(allLinesText.length / BATCH_SIZE); let completedBatches = 0; let allAnalysisResults = []; let allTranslations = []; for (let i = 0; i < allLinesText.length; i += BATCH_SIZE) { if (processId !== currentProcessId) { throw new Error('Process Canceled'); } const batchLines = allLinesText.slice(i, i + BATCH_SIZE); try { const response = await fetch(`http://${serverIp}:3000/api/process-video-subtitles`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines: batchLines, studentLevel: studentLevel }), }); if (!response.ok) throw new Error(`El servidor respondió con estado ${response.status}`); const batchData = await response.json(); allAnalysisResults.push(...batchData.analysisResults); allTranslations.push(...batchData.translations); completedBatches++; updateProgressRing((completedBatches / totalBatches) * 100); } catch (error) { if (error.message === 'Process Canceled') throw error; const errorAnalysis = new Array(batchLines.length).fill({ difficult: [], learning: [] }); const errorTranslations = new Array(batchLines.length).fill("Traducción fallida"); allAnalysisResults.push(...errorAnalysis); allTranslations.push(...errorTranslations); } } return { allAnalysisResults, allTranslations }; }
        async function setupSubtitleObserver() {
            const processId = Date.now();
            currentProcessId = processId;
            if (isAnalyzingSubtitles) console.log(`[Loader] Un análisis anterior está en curso. El nuevo proceso ${processId} lo cancelará.`);
            isAnalyzingSubtitles = true;
            console.log(`[Loader] Iniciando carga de subtítulos para proceso ${processId}...`);

            const videoElement = document.querySelector('.htmlvideoplayer video, .htmlvideoplayer');
            if (!videoElement) {
                if (currentProcessId === processId) isAnalyzingSubtitles = false;
                setTimeout(setupSubtitleObserver, 250);
                return;
            }

            try {
                const subResponse = await fetch(`http://${serverIp}:3000/api/get-subtitles`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ media_details: lastKnownMediaDetails }) });
                if (!subResponse.ok) {
                    const errorText = await subResponse.text();
                    let errorMessage = `El servidor falló (estado ${subResponse.status}).`;
                    try { const errorJson = JSON.parse(errorText); if (errorJson.error) errorMessage = errorJson.error; } catch (e) { console.error("Respuesta de error no-JSON del servidor:", errorText); }
                    throw new Error(errorMessage);
                }
                const srtText = await subResponse.text();

                const parseSrtToCues = (srt) => { const lines = srt.replace(/\r/g, '').split('\n'); const cues = []; let i = 0; while (i < lines.length) { if (lines[i].includes('-->')) { const timeMatch = lines[i].match(/(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/); if (timeMatch) { const startTime = timeMatch[1].replace(',', '.'); const endTime = timeMatch[2].replace(',', '.'); const textLines = []; i++; while (i < lines.length && lines[i].trim() !== '') { textLines.push(lines[i]); i++; } cues.push({ startTime: srtTimeToSeconds(startTime), endTime: srtTimeToSeconds(endTime), text: textLines.join(' ') }); } } i++; } return cues; };
                const srtTimeToSeconds = (time) => { const parts = time.split(/[:,.]/); return parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseInt(parts[2]) + parseInt(parts[3]) / 1000; };
                allCuesCache = parseSrtToCues(srtText);

                allCuesCache.forEach(cue => {
                    const tempDiv = document.createElement('div');
                    tempDiv.innerHTML = cue.text;
                    cue.text = tempDiv.textContent || tempDiv.innerText || "";
                });

                if (allCuesCache.length === 0) throw new Error("El archivo de subtítulos parece estar vacío o en un formato no reconocido.");
                console.log(`[Loader] ✅ Subtítulos parseados y limpiados: ${allCuesCache.length} diálogos encontrados.`);
                lastActiveCueIndex = -1;

                const allLinesText = allCuesCache.map(cue => cue.text);
                const studentLevel = localStorage.getItem('jfmUserVocabLevel') || 'B1';

                document.getElementById('jfm-panel-content').innerHTML = `<div class="jfm-loader-container"><div class="jfm-spinner"></div></div>`;

                const [mainData, minedTimestamps] = await Promise.all([
                    fetch(`http://${serverIp}:3000/api/analyze-vocabulary`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines: allLinesText, studentLevel: studentLevel }) }).then(res => res.ok ? res.json() : Promise.reject(`Error en API de análisis: ${res.status}`)),
                    fetch(`http://${serverIp}:3000/api/mined-sentences?mediaTitle=${encodeURIComponent(lastKnownMediaDetails.fullTitle)}`).then(res => res.json())
                ]);

                if (processId !== currentProcessId) {
                    console.log(`[Loader] Proceso ${processId} obsoleto. Descartando resultados.`);
                    return;
                }

                const rawResults = mainData.analysisResults;

                const allWordsInSubs = new Set(allLinesText.join(' ').toLowerCase().match(/\b[a-z']+\b/g) || []);
                const allHighlightedWords = new Set();
                rawResults.forEach(r => {
                    [...(r.mined || []), ...(r.difficult || []), ...(r.learning || [])].forEach(w => allHighlightedWords.add(w.toLowerCase()));
                });

                const easyInSubs = new Set(), unexaminedInSubs = new Set();
                allWordsInSubs.forEach(word => {
                    if (easyWordsList.has(word)) {
                        unexaminedInSubs.add(word);
                    } else if (!allHighlightedWords.has(word)) {
                        easyInSubs.add(word);
                    }
                });

                currentVideoWordAnalysis = {
                    rawResults,
                    easy: Array.from(easyInSubs).sort(),
                    difficult: Array.from(new Set(rawResults.flatMap(r => [...(r.difficult || []), ...(r.learning || [])]))).sort(),
                    unexamined: Array.from(unexaminedInSubs).sort()
                };

                minedSentencesCache = new Set(minedTimestamps);
                populateSubtitlePanel(allCuesCache, rawResults);

                videoElement.ontimeupdate = () => updateActiveSubtitleLine();
                forceUpdateActiveSubtitleLine(true);
                if (currentView === 'words') loadWordsView();

            } catch (error) {
                console.error("Error fatal al cargar o procesar subtítulos desde el backend:", error);
                showNotification(`Error: ${error.message}`, 'error', 5000);
                document.getElementById('jfm-panel-content').innerHTML = `<div class="jfm-loader-container"><p>Error al cargar subtítulos: ${error.message}</p></div>`;
            } finally {
                if (processId === currentProcessId) {
                    isAnalyzingSubtitles = false;
                }
            }
        }
        function updateActiveSubtitleLine() { const videoCurrentTime = document.querySelector('.htmlvideoplayer video, .htmlvideoplayer')?.currentTime; if (videoCurrentTime === undefined) return; let activeCueIndex = -1, lastPassedCueIndex = -1; for (let i = 0; i < allCuesCache.length; i++) { const cue = allCuesCache[i]; if (cue.startTime <= videoCurrentTime) { lastPassedCueIndex = i; } if (videoCurrentTime >= cue.startTime && videoCurrentTime < cue.endTime) { activeCueIndex = i; break; } } const finalIndexToShow = activeCueIndex !== -1 ? activeCueIndex : lastPassedCueIndex; if (finalIndexToShow !== lastActiveCueIndex) { renderSubtitleState(finalIndexToShow, false); } }
        function forceUpdateActiveSubtitleLine(instantScroll = false) { const videoCurrentTime = document.querySelector('.htmlvideoplayer video, .htmlvideoplayer')?.currentTime; if (videoCurrentTime === undefined) return; let activeCueIndex = -1, lastPassedCueIndex = -1; for (let i = 0; i < allCuesCache.length; i++) { const cue = allCuesCache[i]; if (cue.startTime <= videoCurrentTime) { lastPassedCueIndex = i; } if (videoCurrentTime >= cue.startTime && videoCurrentTime < cue.endTime) { activeCueIndex = i; break; } } const finalIndexToShow = activeCueIndex !== -1 ? activeCueIndex : lastPassedCueIndex; renderSubtitleState(finalIndexToShow, instantScroll); }

        // Reemplaza la función generateLineHTML por completo
        function generateLineHTML(cue, analysis, cueIndex) {
            analysis = analysis || { mined: [], difficult: [], learning: [] };

            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = cue.text;
            const cleanText = tempDiv.textContent || tempDiv.innerText || "";

            let wordObjects = [];
            let wordCounter = 0;
            // --- CAMBIO: La regex ahora también captura corchetes como un grupo separado ---
            cleanText.split(/(\s+|[.,!?()"-]|\[|\])/g).filter(Boolean).forEach(part => {
                const isWord = /\w/.test(part.replace(/['-]/g, ''));
                wordObjects.push({ text: part, isWord: isWord, id: isWord ? `${cueIndex}-${wordCounter}` : null });
                if (isWord) wordCounter++;
            });

            const wordsOnlyInLine = wordObjects.filter(wo => wo.isWord);

            // Identificar grupos verdes (del backend y de la sesión)
            const minedPhrasesFromBackend = (analysis.mined || []).filter(item => item.includes(' '));
            const allKnownGroups = [
                ...minedWordGroups, // Grupos minados en esta sesión
                ...minedPhrasesFromBackend.map(phrase => { // Grupos de recarga de página
                    const phraseWords = phrase.split(' ');
                    let foundIds = [];
                    for (let i = 0; i <= wordsOnlyInLine.length - phraseWords.length; i++) {
                        const segment = wordsOnlyInLine.slice(i, i + phraseWords.length);
                        if (segment.map(wo => wo.text.toLowerCase()).join(' ') === phrase) {
                            foundIds = segment.map(wo => wo.id);
                            break;
                        }
                    }
                    return foundIds;
                }).filter(ids => ids.length > 0)
            ];

            allKnownGroups.forEach(groupIds => {
                const idSet = new Set(groupIds);
                wordObjects.forEach(wo => {
                    if (idSet.has(wo.id)) wo.isMinedGroupPart = true;
                });
            });

            // Identificar grupos azules (temporales)
            const tempGroupIdsInLine = new Set(Array.from(temporaryWordGroupIds).filter(id => id.startsWith(`${cueIndex}-`)));
            if (tempGroupIdsInLine.size > 0) {
                wordObjects.forEach(wo => {
                    if (tempGroupIdsInLine.has(wo.id)) wo.isTempGroupPart = true;
                });
            }

            // Determinar start/end
            for (let i = 0; i < wordObjects.length; i++) {
                const wo = wordObjects[i];
                if (wo.isWord && (wo.isMinedGroupPart || wo.isTempGroupPart)) {
                    const prevWo = i > 0 ? wordObjects[i-1] : null;
                    const nextWo = i < wordObjects.length - 1 ? wordObjects[i+1] : null;

                    if (!prevWo || !prevWo.isMinedGroupPart && !prevWo.isTempGroupPart) wo.isStart = true;
                    if (!nextWo || !nextWo.isMinedGroupPart && !nextWo.isTempGroupPart) wo.isEnd = true;
                }
            }

            // 4. Obtener datos para resaltado individual
            const minedWords = new Set((analysis.mined || []).filter(item => !item.includes(' ')).map(w => w.toLowerCase()));
            const difficultWords = new Set((analysis.difficult || []).map(w => w.toLowerCase()));
            const learningDbWords = new Set((analysis.learning || []).map(w => w.toLowerCase()));


            // 5. Construir el HTML
            return wordObjects.map(wo => {
                // --- CAMBIO: Añadir manejo especial para corchetes ---
                if (wo.text === '[' || wo.text === ']') {
                    return `<span class="jfm-bracket">${wo.text}</span>`;
                }

                if (!wo.isWord) return wo.text; // Devolver espacios y otra puntuación tal cual

                let classes = ['jfm-clickable-word'];

                if (wo.isMinedGroupPart) {
                    classes.push('group-mined', 'jfm-mined-word');
                    if (wo.isStart) classes.push('group-start');
                    if (wo.isEnd) classes.push('group-end');
                } else if (wo.isTempGroupPart) {
                    classes.push('group-learning', 'jfm-learning-word');
                    if (wo.isStart) classes.push('group-start');
                    if (wo.isEnd) classes.push('group-end');
                } else {
                    const wordLower = wo.text.toLowerCase();
                    if (minedWords.has(wordLower)) classes.push('jfm-mined-word');
                    else if (temporaryLearningWords.has(wordLower) || learningDbWords.has(wordLower)) classes.push('jfm-learning-word');
                    else if (difficultWords.has(wordLower)) classes.push('jfm-difficult-word');
                }

                return `<span class="${classes.join(' ')}" data-word-id="${wo.id}">${wo.text}</span>`;
            }).join('');
        }

        // Reemplaza renderSubtitleState
        function renderSubtitleState(newIndex, instantScroll = false) {
            wordCursorIndex = -1;
            currentWordSpans = [];

            const subtitleDisplay = document.getElementById('jfm-active-subtitle-display');
            const cardIcon = document.getElementById('jfm-create-card-icon');
            const menuBtn = document.getElementById('jfm-line-menu-btn');

            if (!subtitleDisplay || !cardIcon || !menuBtn) return;

            if (newIndex !== lastActiveCueIndex) {
                isTranslationRevealed = false;
                hideDictionaryPopup();
            }

            const subsContainer = document.getElementById('jfm-subs-container');
            if (subsContainer) {
                if (lastActiveCueIndex > -1) {
                    const prevActive = subsContainer.querySelector(`.lln-sentence-wrap[data-cue-index='${lastActiveCueIndex}']`);
                    if (prevActive) prevActive.classList.remove('active');
                }
                if (newIndex > -1) {
                    const newActive = subsContainer.querySelector(`.lln-sentence-wrap[data-cue-index='${newIndex}']`);
                    if (newActive) {
                        newActive.classList.add('active');
                        scrollToActiveCue(instantScroll);
                    }
                }
            }

            if (newIndex === -1) {
                subtitleDisplay.innerHTML = '';
                cardIcon.classList.remove('visible');
                menuBtn.classList.remove('visible');
                lastActiveCueIndex = -1;
                return;
            }

            const newActiveCue = allCuesCache[newIndex];
            if (!newActiveCue || !currentVideoWordAnalysis || !currentVideoWordAnalysis.rawResults) return;

            subtitleDisplay.innerHTML = '';
            subtitleDisplay.dataset.cueIndex = newIndex; // Importante para delegación

            // --- LÓGICA SIMPLIFICADA ---
            subtitleDisplay.innerHTML = generateLineHTML(newActiveCue, currentVideoWordAnalysis.rawResults[newIndex], newIndex); // Pasamos 'newIndex'

            // Añadimos los spans a la lista para atajos de teclado
            currentWordSpans = Array.from(subtitleDisplay.querySelectorAll('.jfm-clickable-word'));

            cardIcon.classList.add('visible');
            menuBtn.classList.add('visible');
            cardIcon.onclick = () => handleCreateCard();
            lastActiveCueIndex = newIndex;
        }

        function scrollToActiveCue(instant = false) { if (currentView !== 'subtitles') return; const subsContainer = document.getElementById('jfm-subs-container'); const activeElement = subsContainer?.querySelector('.lln-sentence-wrap.active'); if (activeElement) { const isPanelVisible = document.querySelector('#jfm-side-panel.visible'); if (isPanelVisible && !isElementInScrollView(activeElement, subsContainer)) { activeElement.scrollIntoView({ behavior: instant ? 'auto' : 'smooth', block: 'center' }); } } }

        function updateActionMenuOpenState() {
            const contextMenu = document.getElementById('jfm-context-menu');
            const lineMenuPopup = document.getElementById('jfm-line-menu-popup');
            const isMenuOpen = contextMenu?.style.display === 'block' || lineMenuPopup?.style.display === 'block';
            document.body.classList.toggle('jfm-action-menu-open', isMenuOpen);
        }

        function closeContextMenu() {
            const contextMenu = document.getElementById('jfm-context-menu');
            if (contextMenu) contextMenu.style.display = 'none';
            updateActionMenuOpenState();
        }

        function closeLineMenuPopup() {
            const lineMenuPopup = document.getElementById('jfm-line-menu-popup');
            if (lineMenuPopup) lineMenuPopup.style.display = 'none';
            updateActionMenuOpenState();
        }

        function showContextMenu(event) { event.preventDefault(); event.stopPropagation(); const contextMenu = document.getElementById('jfm-context-menu'); const targetWrapper = event.target.closest('.lln-sentence-wrap'); if (!targetWrapper) return; const cueIndex = targetWrapper.dataset.cueIndex; if (contextMenu.style.display === 'block' && contextMenu.dataset.cueIndex === cueIndex) { closeContextMenu(); return; } closeLineMenuPopup(); pauseVideoForActionMenu(); contextMenu.dataset.cueIndex = cueIndex; const isStarred = starredCues.has(cueIndex); contextMenu.innerHTML = ` <div class="jfm-context-menu-item" data-action="copy">Copiar</div> <div class="jfm-context-menu-item" data-action="toggle-star">${isStarred ? 'Quitar selección' : 'Añadir selección'}</div> `; contextMenu.style.display = 'block'; updateActionMenuOpenState(); const menuWidth = contextMenu.offsetWidth, menuHeight = contextMenu.offsetHeight; const windowWidth = window.innerWidth, windowHeight = window.innerHeight; let left = event.clientX, top = event.clientY; if (left + menuWidth > windowWidth) left = windowWidth - menuWidth - 5; if (top + menuHeight > windowHeight) top = windowHeight - menuHeight - 5; contextMenu.style.left = `${left}px`; contextMenu.style.top = `${top}px`; }
        function handleContextMenuAction(event) { const action = event.target.dataset.action; const contextMenu = document.getElementById('jfm-context-menu'); const cueIndex = contextMenu.dataset.cueIndex; if (!action || !cueIndex) return; const targetCue = allCuesCache[parseInt(cueIndex)]; if (!targetCue) return; if (action === 'copy') { navigator.clipboard.writeText(targetCue.text).then(() => showNotification('¡Texto copiado!', 'success')).catch(() => showNotification('No se pudo copiar el texto.', 'error')); } else if (action === 'toggle-star') { const wrapper = document.querySelector(`.lln-sentence-wrap[data-cue-index="${cueIndex}"]`); if (starredCues.has(cueIndex)) { starredCues.delete(cueIndex); wrapper?.classList.remove('starred'); } else { starredCues.add(cueIndex); wrapper?.classList.add('starred'); } } closeContextMenu(); }
        function processTranslationQueue() { if (translationQueue.length === 0) return; const allIndices = translationQueue.flatMap(b => b.indices); const allTexts = translationQueue.flatMap(b => b.texts); translationQueue = []; fetch(`http://${serverIp}:3000/api/translate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts: allTexts }) }).then(res => res.json()).then(data => { if (data.translations) { data.translations.forEach((t, i) => { translationCache[allIndices[i]] = t || "Traducción no disponible"; }); if (allIndices.includes(lastActiveCueIndex)) renderSubtitleState(lastActiveCueIndex, true); } }).catch(err => { console.error("Error en petición de traducción por lotes:", err); allIndices.forEach(i => { translationCache[i] = "Traducción no disponible"; }); if (allIndices.includes(lastActiveCueIndex)) renderSubtitleState(lastActiveCueIndex, true); }); }
        function fetchTranslations(startIndex) { const batchSize = parseInt(localStorage.getItem('jfmBatchSize') || '5', 10); const textsToTranslate = [], indicesToTranslate = []; for (let i = 0; i < batchSize; i++) { const currentIndex = startIndex + i; if (currentIndex < allCuesCache.length && !translationCache[currentIndex]) { const inQueue = translationQueue.some(b => b.indices.includes(currentIndex)); if (!inQueue) { indicesToTranslate.push(currentIndex); textsToTranslate.push(allCuesCache[currentIndex].text); } } } if (textsToTranslate.length > 0) { translationQueue.push({ indices: indicesToTranslate, texts: textsToTranslate }); clearTimeout(window.jfmTranslateTimeout); window.jfmTranslateTimeout = setTimeout(processTranslationQueue, 250); } }
        function loadWordsView() { const panelContent = document.getElementById("jfm-panel-content"); if (!currentVideoWordAnalysis) { panelContent.innerHTML = `<div class="jfm-loader-container"><p>Primero, mira un video para analizar las palabras.</p></div>`; return; } panelContent.innerHTML = createWordsViewHTML(currentVideoWordAnalysis); document.getElementById("pill-easy").addEventListener("click", () => toggleWordSectionVisibility("easy")); document.getElementById("pill-difficult").addEventListener("click", () => toggleWordSectionVisibility("difficult")); document.getElementById("pill-unexamined").addEventListener("click", () => toggleWordSectionVisibility("unexamined")); }
        function toggleWordSectionVisibility(sectionId) { document.getElementById(`section-${sectionId}`)?.classList.toggle("hidden"); document.getElementById(`pill-${sectionId}`)?.classList.toggle("dimmed"); }

        // Reemplaza la función handleCreateCard por completo
        function handleCreateCard() {
            const cardIcon = document.getElementById("jfm-create-card-icon");
            if (cardIcon.classList.contains("loading")) return;

            // Logic to get indices from old function, because new function needs it for context
            let indicesToProcess = new Set();
            const hadStarredCues = starredCues.size > 0;
            if (hadStarredCues) {
                starredCues.forEach(idx => indicesToProcess.add(parseInt(idx, 10)));
                if (lastActiveCueIndex !== -1) indicesToProcess.add(lastActiveCueIndex);
            } else {
                if (lastActiveCueIndex !== -1) indicesToProcess.add(lastActiveCueIndex);
            }
            const sortedIndices = Array.from(indicesToProcess).sort((a, b) => a - b);

            if (sortedIndices.length === 0) return;
            const mainCueIndex = lastActiveCueIndex; // Mining targets are ONLY from the active line

            // Ensure the active line is part of the context, otherwise it's weird
            if (mainCueIndex === -1 || !indicesToProcess.has(mainCueIndex)) {
                 showNotification("No active line to mine from.", "info");
                 return;
            }

            // --- INICIO DE LA LÓGICA DE MINADO MÚLTIPLE ---

            // 1. Recopilar TODOS los objetivos potenciales (palabras y grupos)
            const allTargets = new Map();
            const lineText = allCuesCache[mainCueIndex].text;
            const lineAnalysis = currentVideoWordAnalysis.rawResults[mainCueIndex];

            // a) Grupos azules temporales
            const groupIdsToMine = Array.from(temporaryWordGroupIds).filter(id => id.startsWith(`${mainCueIndex}-`));
            if (groupIdsToMine.length > 1) {
                // Logic to build phrase from old function
                const lineWordObjects = [];
                (allCuesCache[mainCueIndex].text.match(/\b[a-zA-Z'-]+\b/g) || []).forEach(word => lineWordObjects.push(word));

                const groupWords = groupIdsToMine.map(id => {
                    const wordIndex = parseInt(id.split('-')[1]);
                    return lineWordObjects[wordIndex];
                }).filter(Boolean); // Filter out potential undefineds
                const groupedPhrase = groupWords.join(' ');

                if (groupedPhrase) {
                   allTargets.set(groupedPhrase.toLowerCase(), { type: 'group', text: groupedPhrase, ids: groupIdsToMine });
                }
            }

            // b) Palabras individuales (naranjas y azules)
            const lineWords = (lineText.match(/\b[a-zA-Z'-]+\b/g) || []);
            lineWords.forEach(word => {
                const wordLower = word.toLowerCase();
                // Si ya es parte de un grupo, lo ignoramos
                if (Array.from(allTargets.values()).some(t => t.type === 'group' && t.text.toLowerCase().includes(wordLower))) {
                    return;
                }

                // Combining logic from old function: difficult and learning words are targets
                const isDifficult = (lineAnalysis.difficult || []).some(w => w.toLowerCase() === wordLower);
                const isLearning = (lineAnalysis.learning || []).some(w => w.toLowerCase() === wordLower);

                if (temporaryLearningWords.has(wordLower) || isDifficult || isLearning) {
                    allTargets.set(wordLower, { type: 'word', text: word });
                }
            });

            if (allTargets.size === 0) {
                showNotification("No hay palabras nuevas para minar en esta línea.", "info");
                return;
            }

            // 2. Preparar los datos comunes y despachar las peticiones
            cardIcon.classList.add("loading");
            const cuesData = sortedIndices.map(index => allCuesCache[index]);
            const textContent = cuesData.map(cue => cue.text).join('<br>');

            const creationPromises = [];
            const allMinedItemsForVisualUpdate = [];

            for (const target of allTargets.values()) {
                allMinedItemsForVisualUpdate.push(target);

                const payload = {
                    media_details: lastKnownMediaDetails,
                    content: textContent,
                    source_timestamp: cuesData[0].startTime,
                    endTime: cuesData[cuesData.length - 1].endTime,
                    target_words: [target.text] // ¡Enviamos solo UN objetivo por tarjeta!
                };

                const promise = fetch(`http://${serverIp}:3000/api/sentences`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload)
                });
                creationPromises.push(promise);
            }

            // 3. Procesar los resultados y actualizar la UI una sola vez al final
            Promise.all(creationPromises)
            .then(responses => {
                if (responses.some(res => !res.ok)) throw new Error("Al menos una tarjeta falló al crearse.");

                // Mark all cues in the context as "mined"
                sortedIndices.forEach(index => {
                    if (allCuesCache[index]) minedSentencesCache.add(String(allCuesCache[index].startTime));
                });

                // Clear starred cues if they were used for context
                if(hadStarredCues) {
                    starredCues.clear();
                }

                // Si todo fue bien, actualizamos el estado visual de todos los objetivos
                allMinedItemsForVisualUpdate.forEach(target => {
                    if (target.type === 'group') {
                        minedWordGroups.push(target.ids);
                        target.ids.forEach(id => temporaryWordGroupIds.delete(id));
                    } else {
                        // This function is designed to handle an array of words
                        updateWordColorsAfterMining([target.text]);
                    }
                });

                // Refresco final y único de la UI
                const subsContainer = document.getElementById('jfm-subs-container');
                const scrollPosition = subsContainer ? subsContainer.scrollTop : 0;
                populateSubtitlePanel(allCuesCache, currentVideoWordAnalysis.rawResults);
                if (subsContainer) subsContainer.scrollTop = scrollPosition;
                forceUpdateActiveSubtitleLine(true);
            })
            .catch(err => {
                showNotification(`Error al crear tarjetas: ${err.message}`, 'error');
                // Aquí no revertimos el estado visual, para que el usuario pueda intentar de nuevo
            })
            .finally(() => {
                cardIcon.classList.remove("loading");
            });
        }

        function setupPanelEventListeners() { const sidePanel = document.getElementById("jfm-side-panel"); const greenBar = document.getElementById("jellyfin-green-bar"); if (!sidePanel || !greenBar) { setTimeout(setupPanelEventListeners, 200); return; } const jfmControls = [sidePanel, greenBar]; jfmControls.forEach(el => { el.addEventListener("mouseenter", () => { document.body.classList.add("jfm-controls-hover"); }); el.addEventListener("mouseleave", () => { document.body.classList.remove("jfm-controls-hover"); }); }); }
        function startSubtitleHidingObserver() { const videoOsdPage = document.getElementById("videoOsdPage"); if (!videoOsdPage) { setTimeout(startSubtitleHidingObserver, 100); return; } const callback = (mutationsList) => { for (const mutation of mutationsList) { if (mutation.type === 'childList') { for (const node of mutation.addedNodes) { if (node.nodeType === 1) { ['.videoSubtitles', '.htmlVideoPlayerSubtitle', '.subtitle-container'].forEach(selector => { if (node.matches(selector)) node.style.setProperty('display', 'none', 'important'); node.querySelectorAll(selector).forEach(child => child.style.setProperty('display', 'none', 'important')); }); } } } } }; subtitleObserver = new MutationObserver(callback); subtitleObserver.observe(videoOsdPage, { childList: true, subtree: true }); }
        function showNotification(message, type = 'info', duration = 3000) { }
        function updateProgressRing(percent) { const circle = document.querySelector('.jfm-progress-ring__circle[stroke="var(--active-color)"]'); if (!circle) return; const radius = circle.r.baseVal.value, circumference = radius * 2 * Math.PI; circle.style.strokeDasharray = `${circumference} ${circumference}`; circle.style.strokeDashoffset = circumference - (percent / 100) * circumference; }
        function createToggleButton() { const button = document.createElement("div"); button.id = "jfm-toggle-button"; button.className = "lln-toggle-vertical-view"; button.innerHTML = `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 640 640"><path fill="#fff" d="M524.8 288h-409.6c-17.664 0-19.2 14.304-19.2 32s1.536 32 19.2 32h409.6c-17.664 0-19.2-14.304-19.2-32s-1.536-32-19.2-32zM524.8 416h-409.6c-17.664 0-19.2 14.304-19.2 32s1.536 32 19.2 32h409.6c-17.664 0 19.2-14.304 19.2-32s-1.536-32-19.2-32zM115.2 224h409.6c-17.664 0-19.2 14.304-19.2-32s-1.536-32-19.2-32h-409.6c-17.664 0-19.2 14.304-19.2 32s1.536 32 19.2 32z"></path></svg>`; return button; }
        function isElementInScrollView(element, container) { if (!element || !container) return false; const { top, bottom } = element.getBoundingClientRect(); const { top: containerTop, bottom: containerBottom } = container.getBoundingClientRect(); return top >= containerTop && bottom <= containerBottom; }

        // Reemplaza populateSubtitlePanel
        function populateSubtitlePanel(cues, analysisResults) {
            const panelContent = document.getElementById("jfm-panel-content");
            if (!panelContent) return;
            let subsContainer = document.getElementById("jfm-subs-container");
            if (!subsContainer) {
                panelContent.innerHTML = ''; // Clear potential old content
                subsContainer = document.createElement('div');
                subsContainer.id = 'jfm-subs-container';
                subsContainer.className = 'lln-vertical-view-subs';
                panelContent.appendChild(subsContainer);
            } else {
                subsContainer.innerHTML = "";
            }

            const GAP_BASE = 7, GAP_TIME_MULTIPLIER = 5, GAP_MAX = 50;

            cues.forEach((cue, index) => {
                const subWrapper = document.createElement("div");
                subWrapper.className = "lln-vertical-view-sub lln-sentence-wrap";
                subWrapper.dataset.cueIndex = String(index);

                if (minedSentencesCache.has(String(cue.startTime))) subWrapper.classList.add('mined');
                if (starredCues.has(String(index))) subWrapper.classList.add('starred');

                if (index > 0) {
                    const timeDiff = cue.startTime - cues[index - 1].endTime;
                    subWrapper.style.marginTop = `${Math.min(GAP_BASE + Math.max(0, timeDiff) * GAP_TIME_MULTIPLIER, GAP_MAX)}px`;
                }

                subWrapper.addEventListener("click", (e) => {
                    if (e.target.closest('.jfm-cue-actions-btn') || e.target.closest('.jfm-clickable-word')) return;
                    const videoElement = document.querySelector(".htmlvideoplayer video, .htmlvideoplayer");
                    if (videoElement) videoElement.currentTime = cue.startTime;
                });

                const subText = document.createElement("div");
                subText.className = "lln-sub-text";
                subText.dataset.cueIndex = String(index); // Importante para la delegación de eventos
                subText.innerHTML = generateLineHTML(cue, analysisResults[index], index); // Pasamos el 'index'
                subWrapper.appendChild(subText);

                const starIcon = document.createElement('div');
                starIcon.className = 'jfm-star-icon';
                starIcon.innerHTML = '★';
                subWrapper.appendChild(starIcon);

                const actionsBtn = document.createElement('div');
                actionsBtn.className = 'jfm-cue-actions-btn';
                actionsBtn.innerHTML = '⋮';
                actionsBtn.title = 'Acciones';
                actionsBtn.addEventListener('click', showContextMenu);
                subWrapper.appendChild(actionsBtn);

                subsContainer.appendChild(subWrapper);
            });
        }

        function createPanelElement() { const panel = document.createElement("div"); panel.id = "jfm-side-panel"; panel.className = "lln-side-panel"; panel.innerHTML = ` <div class="lln-vertical-view-tabs"> <div id="jfm-tab-subs" class="lln-vv-tab-title active">Subtítulos</div> <div id="jfm-tab-words" class="lln-vv-tab-title">Palabras</div> <div class="lln-vv-toolbar-controls"> <div id="jfm-settings-btn" class="lln-vv-toolbar-btn" title="Ajustes"> <img src="${chrome.runtime.getURL("icons/configuracion.png")}" alt="Settings"> </div> <div id="jfm-close-btn" class="lln-vv-toolbar-btn" title="Cerrar"> <svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="21" height="21" viewBox="0 0 352 448"><path fill="currentColor" d="M324.5 330.5c0 6.25-2.5 12.5-7 17l-34 34c-4.5 4.5-10.75 7-17 7s-12.5-2.5-17-7l-73.5-73.5-73.5 73.5c-4.5 4.5-10.75 7-17 7s-12.5-2.5-17-7l-34-34c-4.5-4.5-7-10.75-7-17s2.5-12.5 7-17l73.5-73.5-73.5-73.5c-4.5-4.5-7-10.75-7-17s2.5-12.5 7-17l34-34c-4.5-4.5 10.75-7 17-7s12.5 2.5 17 7l73.5 73.5 73.5-73.5c4.5-4.5 10.75-7 17-7s12.5 2.5 17 7l34 34c4.5 4.5 7 10.75 7 17s-2.5 12.5-7 17l-73.5 73.5 73.5 73.5c4.5 4.5 7 10.75 7 17z"></path></svg> </div> </div> </div> <div id="jfm-panel-content"><div id="jfm-subs-container" class="lln-vertical-view-subs"></div></div> <div id="jfm-progress-overlay"> <div class="jfm-loader-container"> <div class="jfm-progress-ring-container"> <svg class="jfm-progress-ring" width="60" height="60"><circle stroke="#333" stroke-width="4" fill="transparent" r="26" cx="30" cy="30"/><circle class="jfm-progress-ring__circle" stroke="var(--active-color)" stroke-width="4" fill="transparent" r="26" cx="30" cy="30"/></svg> </div><p>Procesando subtítulos...</p> </div> </div> `; return panel; }
        function createWordsViewHTML(analysis) { const icons = { easy: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 24 24'%3E%3Cpath fill='%239CFFCD' d='M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z'/%3E%3C/svg%3E", difficult: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 24 24'%3E%3Cpath fill='%23FCA657' d='M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z'/%3E%3C/svg%3E", unexamined: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 24 24'%3E%3Cg transform='rotate(45 12 12)'%3E%3Cpath fill='%239e9e9e' d='M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm-1-13h2v6h-2V7zm0 8h2v2h-2v-2z'/%3E%3C/g%3E%3C/svg%3E" }; const createPills = () => `<div class="stats-container-wrapper"><div class="stats-container"><div id="pill-easy" class="stat-pill"><img src="${icons.easy}" alt="Fáciles"><span style="color:#9CFFCD">${analysis.easy.length}</span></div><div id="pill-difficult" class="stat-pill"><img src="${icons.difficult}" alt="Difíciles"><span style="color:#FCA657">${analysis.difficult.length}</span></div><div id="pill-unexamined" class="stat-pill"><img src="${icons.unexamined}" alt="No Revisadas"><span style="color:#9e9e9e">${analysis.unexamined.length}</span></div></div></div>`; const createSection = (title, words, sectionId) => { if (words.length === 0) return `<div id="section-${sectionId}" class="word-section"><h3 class="section-title">${title}</h3><div class="word-block empty"><span>No hay palabras en esta categoría.</span></div></div>`; let blocksHTML = ""; const chunkSize = 20; for (let i = 0; i < words.length; i += chunkSize) { blocksHTML += `<div class="word-block">${words.slice(i, i + chunkSize).map(word => `<span>${word}</span>`).join("")}</div>`; } return `<div id="section-${sectionId}" class="word-section"><h3 class="section-title">${title}</h3>${blocksHTML}</div>`; }; return `<div id="jfm-words-view-container">${createPills()}<div class="word-sections-wrapper">${createSection("Palabras Fáciles", analysis.easy, "easy")}${createSection("Palabras Difíciles", analysis.difficult, "difficult")}${createSection("No Revisadas", analysis.unexamined, "unexamined")}</div></div>`; }
        function createAndInjectSettingsModal() { const settingsOverlay = document.createElement('div'); settingsOverlay.id = 'jfm-settings-overlay'; settingsOverlay.innerHTML = ` <div class="jfm-settings-modal" onclick="event.stopPropagation()"> <div class="jfm-settings-header"> <h2>Configuración</h2> <span class="jfm-settings-close-btn">&times;</span> </div> <div class="jfm-settings-body"> <nav class="jfm-settings-nav"> <h3>Atajos de teclado:</h3> </nav> <main id="jfm-settings-content" class="jfm-settings-content"></main> </div> </div> `; settingsOverlay.addEventListener('click', (e) => { if (e.target.id === 'jfm-settings-overlay') { saveSettings(); settingsOverlay.classList.remove('visible'); } }); document.body.appendChild(settingsOverlay); const vocabOverlay = document.createElement('div'); vocabOverlay.id = 'jfm-vocab-level-overlay'; document.body.appendChild(vocabOverlay); if (!document.getElementById('jfm-global-tooltip')) { globalTooltip = document.createElement('div'); globalTooltip.id = 'jfm-global-tooltip'; document.body.appendChild(globalTooltip); } }

        function renderSettingsContent() {
            const navPane = document.querySelector('.jfm-settings-nav');
            const contentPane = document.getElementById('jfm-settings-content');
            if (!contentPane || !navPane) return;

            const userLevel = localStorage.getItem('jfmUserVocabLevel');
            const translationMethod = localStorage.getItem('jfmTranslationMethod') || 'disabled';
            const translationVisibility = localStorage.getItem('jfmTranslationVisibility') || 'right-click';
            const batchSize = localStorage.getItem('jfmBatchSize') || 5;
            const pauseOnDictionaryOpen = localStorage.getItem('jfmPauseOnDictionaryOpen') !== 'false';
            const resumeAfterDictionaryClose = localStorage.getItem('jfmResumeAfterDictionaryClose') !== 'false';

            navPane.innerHTML = `<h3>Atajos de Teclado</h3><ul class="jfm-shortcuts-list"><li><span>Crear tarjeta Anki</span><span class="shortcut-keys"><kbd>R</kbd></span></li><li><span>Añadir/Quitar para fusionar</span><span class="shortcut-keys"><kbd>X</kbd></span></li><li><span>Diálogo siguiente</span><span class="shortcut-keys"><kbd>D</kbd> / <kbd>→</kbd></span></li><li><span>Diálogo anterior</span><span class="shortcut-keys"><kbd>A</kbd> / <kbd>←</kbd></span></li><li><span>Repetir diálogo actual</span><span class="shortcut-keys"><kbd>S</kbd></span></li><li><span>Pausar / Reproducir</span><span class="shortcut-keys"><kbd>W</kbd> / <kbd>Espacio</kbd></span></li><li><span>Silenciar / Activar sonido</span><span class="shortcut-keys"><kbd>M</kbd></span></li><li><span>Subir / Bajar volumen</span><span class="shortcut-keys"><kbd>↑</kbd> / <kbd>↓</kbd></span></li><li><span>Abrir / Cerrar panel</span><span class="shortcut-keys"><kbd>Ctrl</kbd>+<kbd>E</kbd></span></li><li><span>Abrir diccionario</span><span class="shortcut-keys"><kbd>E</kbd></span></li><li><span>Pantalla Completa</span><span class="shortcut-keys"><kbd>F</kbd></span></li><li><span>Revelar la traducción</span><span class="shortcut-keys"><kbd>T</kbd></span></li><li><span>Cerrar diccionario</span><span class="shortcut-keys"><kbd>Esc</kbd></span></li><li><span>Seleccionar palabra</span><span class="shortcut-keys"><kbd>Ctrl</kbd>+<kbd>←</kbd>/<kbd>→</kbd></span></li><li><span>Marcar palabra como difícil</span><span class="shortcut-keys"><kbd>Ctrl</kbd>+<kbd>B</kbd></span></li></ul>`;

            contentPane.innerHTML = `
                <div class="jfm-settings-section">
                    <h3>Rutas de Carpetas</h3>
                    <p class="jfm-settings-description">Introduce las rutas completas a tus carpetas de medios.</p>
                    <div class="jfm-settings-option"><label for="jfm-series-path">Series</label><input type="text" id="jfm-series-path" class="jfm-text-input" placeholder="Ej: C:/Videos/Series" autocomplete="off"></div>
                    <div class="jfm-settings-option"><label for="jfm-movies-path">Películas</label><input type="text" id="jfm-movies-path" class="jfm-text-input" placeholder="Ej: D:/Media/Peliculas" autocomplete="off"></div>
                </div>
                <div class="jfm-centered-separator"></div>
                <div class="jfm-settings-section">
                    <h3>Configuración de Anki</h3>
                    <div class="jfm-settings-option"><label for="jfm-anki-media-path">Anki Media</label><input type="text" id="jfm-anki-media-path" class="jfm-text-input" placeholder="Ej: .../collection.media" autocomplete="off"></div>
                    <div class="jfm-settings-option"><label for="jfm-deck-name">Nombre del Mazo</label><input type="text" id="jfm-deck-name" class="jfm-text-input" placeholder="Ej: Jellyfin Mining" autocomplete="off"></div>
                    <div class="jfm-settings-option"><label for="jfm-model-name">Tipo de Nota</label><input type="text" id="jfm-model-name" class="jfm-text-input" placeholder="Ej: TarjetaMinado" autocomplete="off"></div>
                    <div class="jfm-settings-option"><label for="jfm-anki-tags">Etiquetas</label><input type="text" id="jfm-anki-tags" class="jfm-text-input" placeholder="Ej: libro_x, leccion_5" autocomplete="off"></div>
                </div>
                <div class="jfm-centered-separator"></div>
                <div class="jfm-settings-section">
                    <h3>Aprendizaje Inteligente (i+1)</h3>
                    <p class="jfm-settings-description">Mejora el resaltado de palabras basado en tu progreso real.</p>
                    <div class="jfm-settings-option"><label for="jfm-anki-profile-path">Perfil de Anki</label><input type="text" id="jfm-anki-profile-path" class="jfm-text-input" placeholder="Ej: C:/Users/.../Anki2/User 1" autocomplete="off"></div>
                    <div class="jfm-settings-option"><label for="jfm-enable-ankimorphs">Usar AnkiMorphs</label><div class="jfm-control-wrapper"><label class="switch"><input type="checkbox" id="jfm-enable-ankimorphs"><span class="slider round"></span></label><div class="jfm-info-tooltip" data-tooltip="Si está activado, se leerá la base de datos de AnkiMorphs para un reconocimiento de vocabulario más preciso. Requiere AnkiMorphs.">i</div></div></div>
                </div>
                <div class="jfm-centered-separator"></div>
                <div class="jfm-settings-section">
                   <div class="jfm-settings-option"><label>Nivel de Vocabulario</label><div class="jfm-control-wrapper"><button id="jfm-change-level-btn" class="jfm-edit-level-btn">Establecer nivel de vocabulario</button>${userLevel ? `<div class="jfm-info-tooltip" data-tooltip="Tu nivel base es: <strong>${userLevel}</strong>. Las palabras por encima de este nivel (y que no conozcas) serán resaltadas.">i</div>` : ''}</div></div>
                </div>
                <div class="jfm-centered-separator"></div>
                <div class="jfm-settings-section">
                    <h3>Reproduccion</h3>
                    <div class="jfm-settings-option jfm-playback-option"><label for="jfm-pause-on-dictionary">Pausar con diccionario</label><div class="jfm-control-wrapper"><label class="switch"><input type="checkbox" id="jfm-pause-on-dictionary" ${pauseOnDictionaryOpen ? 'checked' : ''}><span class="slider round"></span></label><div class="jfm-info-tooltip" data-tooltip="Pausa el video automaticamente cuando abres el diccionario desde una palabra del subtitulo inferior o del panel lateral.">i</div></div></div>
                    <div class="jfm-settings-option jfm-playback-option"><label for="jfm-resume-after-dictionary">Reanudar al cerrar</label><div class="jfm-control-wrapper"><label class="switch"><input type="checkbox" id="jfm-resume-after-dictionary" ${resumeAfterDictionaryClose ? 'checked' : ''}><span class="slider round"></span></label><div class="jfm-info-tooltip" data-tooltip="Si el diccionario pauso el video, lo vuelve a reproducir automaticamente al cerrar el diccionario.">i</div></div></div>
                </div>
                <div class="jfm-centered-separator"></div>
                <div class="jfm-settings-section">
                    <h3>Traducciones</h3>
                    <div class="jfm-settings-option"><label for="jfm-translation-method">Método</label><div class="jfm-control-wrapper"><div class="jfm-custom-select-wrapper has-arrow" style="width: 200px;"><select id="jfm-translation-method"><option value="disabled">Desactivado</option><option value="batch-realtime">En Tiempo Real</option><option value="preload-all">Pre-cargar Todo</option></select></div></div></div>
                    <div id="jfm-visibility-option-container" class="jfm-settings-option"><label for="jfm-translation-visibility">Visibilidad</label><div class="jfm-control-wrapper"><div class="jfm-custom-select-wrapper has-arrow" style="width: 200px;"><select id="jfm-translation-visibility"><option value="right-click">Click Derecho</option><option value="always-show">Mostrar siempre</option></select></div></div></div>
                    <div id="jfm-batch-size-option-container" class="jfm-settings-option"><label for="jfm-batch-size">Tamaño del Lote</label><div class="jfm-control-wrapper"><div class="jfm-custom-select-wrapper" style="width: 80px;"><input type="number" id="jfm-batch-size" min="1" max="20" value="${batchSize}"></div><div class="jfm-info-tooltip" data-tooltip="Cuántos diálogos traducir a la vez.">i</div></div></div>
                </div>
            `;

            fetch(`http://${serverIp}:3000/api/config`).then(res => res.json()).then(config => {
                document.getElementById('jfm-series-path').value = config.seriesPath || '';
                document.getElementById('jfm-movies-path').value = config.moviesPath || '';
                document.getElementById('jfm-anki-media-path').value = config.ankiPath || '';
                document.getElementById('jfm-deck-name').value = config.ankiDeckName || '';
                document.getElementById('jfm-model-name').value = config.ankiModelName || '';
                document.getElementById('jfm-anki-tags').value = config.ankiTags || '';
                document.getElementById('jfm-anki-profile-path').value = config.ankiProfilePath || '';
                document.getElementById('jfm-enable-ankimorphs').checked = !!config.enableAnkiMorphs;
            });

            setTimeout(() => {
                document.querySelectorAll('.jfm-text-input').forEach(input => input.addEventListener('blur', saveSettings));
                document.getElementById('jfm-enable-ankimorphs').addEventListener('change', saveSettings);
                document.getElementById('jfm-pause-on-dictionary').addEventListener('change', (e) => { localStorage.setItem('jfmPauseOnDictionaryOpen', e.target.checked ? 'true' : 'false'); });
                document.getElementById('jfm-resume-after-dictionary').addEventListener('change', (e) => { localStorage.setItem('jfmResumeAfterDictionaryClose', e.target.checked ? 'true' : 'false'); });
                document.querySelectorAll('.jfm-info-tooltip').forEach(icon => { icon.addEventListener('mouseenter', (e) => { const text = e.target.dataset.tooltip; const rect = e.target.getBoundingClientRect(); globalTooltip.innerHTML = text; globalTooltip.classList.add('visible'); const tooltipRect = globalTooltip.getBoundingClientRect(); let top = rect.top - tooltipRect.height - 10; let left = rect.left + (rect.width / 2) - (tooltipRect.width / 2); globalTooltip.classList.remove('arrow-top', 'arrow-bottom'); if (top < 0) { top = rect.bottom + 10; globalTooltip.classList.add('arrow-top'); } else { globalTooltip.classList.add('arrow-bottom'); } if (left < 0) left = 5; if (left + tooltipRect.width > window.innerWidth) left = window.innerWidth - tooltipRect.width - 5; globalTooltip.style.top = `${top}px`; globalTooltip.style.left = `${left}px`; }); icon.addEventListener('mouseleave', () => { globalTooltip.classList.remove('visible'); }); });
                document.getElementById('jfm-change-level-btn').addEventListener('click', () => loadVocabTestIntoModal());

                if (!userLevel) { document.getElementById('jfm-settings-overlay').classList.remove('visible'); loadVocabTestIntoModal(); }
                const methodSelect = document.getElementById('jfm-translation-method');
                const visibilitySelect = document.getElementById('jfm-translation-visibility');
                const batchSizeInput = document.getElementById('jfm-batch-size');
                methodSelect.value = translationMethod;
                visibilitySelect.value = translationVisibility;
                methodSelect.addEventListener('change', (e) => { localStorage.setItem('jfmTranslationMethod', e.target.value); updateTranslationSettingsUI(); if (uiInjected) setupSubtitleObserver(); });
                visibilitySelect.addEventListener('change', (e) => { localStorage.setItem('jfmTranslationVisibility', e.target.value); forceUpdateActiveSubtitleLine(true); });
                batchSizeInput.addEventListener('change', (e) => { localStorage.setItem('jfmBatchSize', e.target.value); });
                updateTranslationSettingsUI();
            }, 100);
        }

        function saveSettings() {
            const newConfig = {
                seriesPath: document.getElementById('jfm-series-path').value.trim().replace(/\\/g, '/'),
                moviesPath: document.getElementById('jfm-movies-path').value.trim().replace(/\\/g, '/'),
                ankiPath: document.getElementById('jfm-anki-media-path').value.trim().replace(/\\/g, '/'),
                ankiDeckName: document.getElementById('jfm-deck-name').value.trim(),
                ankiModelName: document.getElementById('jfm-model-name').value.trim(),
                ankiTags: document.getElementById('jfm-anki-tags').value.trim(),
                ankiProfilePath: document.getElementById('jfm-anki-profile-path').value.trim().replace(/\\/g, '/'),
                enableAnkiMorphs: document.getElementById('jfm-enable-ankimorphs').checked
            };

            fetch(`http://${serverIp}:3000/api/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newConfig)
            })
            .then(res => {
                if (!res.ok) throw new Error(`El servidor respondió con estado ${res.status}`);
                return res.json();
            })
            .then(data => {
                if (data.success) {
                    console.log('Configuración guardada con éxito en el backend.');
                    showNotification('Configuración guardada.', 'success');
                } else {
                    console.error('Error guardando configuración:', data.error);
                    showNotification('Error al guardar configuración.', 'error');
                }
            })
            .catch(err => {
                console.error('Error de conexión al guardar configuración:', err);
                showNotification('Error de conexión al guardar.', 'error');
            });
        }

        function loadVocabTestIntoModal() { const vocabOverlay = document.getElementById('jfm-vocab-level-overlay'); vocabOverlay.innerHTML = `<div class="jfm-vocab-level-modal"><div class="jfm-loader-container"><div class="jfm-spinner"></div><p>Cargando prueba...</p></div></div>`; vocabOverlay.classList.add('visible'); fetch(`http://${serverIp}:3000/api/vocab-test-data`).then(res => res.ok ? res.json() : Promise.reject("Error fetching vocab data")).then(data => { vocabOverlay.innerHTML = createVocabTestView(data); const wordList = vocabOverlay.querySelector('.jfm-vt-word-list'); const rows = vocabOverlay.querySelectorAll('.jfm-vt-row'); const exampleText = vocabOverlay.querySelector('.jfm-vt-example-text-container'); const setLevelBtn = vocabOverlay.querySelector('.jfm-vt-set-level-btn'); let selectedLevel = localStorage.getItem('jfmUserVocabLevel') || 'B1'; const CEFR_ORDER = { 'a1': 1, 'a2': 2, 'b1': 3, 'b2': 4, 'c1': 5, 'c2': 6, 'c2+': 7 }; const updateHighlighting = (hoveredLevel, isHoverEvent) => { const hoveredLevelValue = CEFR_ORDER[hoveredLevel.toLowerCase()]; if (!isHoverEvent) { rows.forEach(row => { const rowLevelValue = CEFR_ORDER[row.dataset.level.toLowerCase()]; const wordsInRow = row.querySelectorAll('.jfm-vt-words span'); wordsInRow.forEach(wordSpan => { wordSpan.classList.remove('known-word', 'unknown-word'); if (rowLevelValue <= hoveredLevelValue) { wordSpan.classList.add('known-word'); } else { wordSpan.classList.add('unknown-word'); } }); }); } const wordsInExample = exampleText.querySelectorAll('span[data-level]'); wordsInExample.forEach(span => { const wordLevelValue = CEFR_ORDER[span.dataset.level.toLowerCase()]; span.className = (wordLevelValue <= hoveredLevelValue) ? 'known-word' : 'unknown-word'; }); }; const setSelection = (level) => { rows.forEach(r => r.classList.remove('selected')); const targetRow = Array.from(rows).find(r => r.dataset.level === level); if (targetRow) { targetRow.classList.add('selected'); } }; rows.forEach(row => { row.addEventListener('mouseenter', () => updateHighlighting(row.dataset.level, true)); row.addEventListener('click', () => { selectedLevel = row.dataset.level; setSelection(selectedLevel); updateHighlighting(selectedLevel, false); }); }); wordList.addEventListener('mouseleave', () => { updateHighlighting(selectedLevel, true); }); setLevelBtn.addEventListener('click', () => { const oldLevel = localStorage.getItem('jfmUserVocabLevel'); localStorage.setItem('jfmUserVocabLevel', selectedLevel); showNotification(`Nivel de vocabulario establecido en ${selectedLevel.toUpperCase()}.`, 'success'); vocabOverlay.classList.remove('visible'); renderSettingsContent(); if (selectedLevel !== oldLevel) { setupSubtitleObserver(); } }); setSelection(selectedLevel); updateHighlighting(selectedLevel, false); vocabOverlay.querySelector('.jfm-settings-close-btn').addEventListener('click', () => vocabOverlay.classList.remove('visible')); vocabOverlay.addEventListener('click', (e) => { if (e.target.id === 'jfm-vocab-level-overlay') vocabOverlay.classList.remove('visible'); }); }).catch(error => { console.error("Error al cargar la prueba de vocabulario:", error); vocabOverlay.innerHTML = `<div class="jfm-vocab-level-modal"><div class="jfm-loader-container"><p>Error al cargar.</p></div></div>`; }); }
        function createVocabTestView(data) { const levels = data.tiers; const processedExampleHTML = data.exampleHTML; let rowsHTML = ''; levels.forEach(tier => { rowsHTML += ` <div class="jfm-vt-row" data-level="${tier.level}"> <div class="jfm-vt-level">${tier.level.toUpperCase()}</div> <div class="jfm-vt-words"> ${tier.words.map(w => `<span>${w}</span>`).join('')} </div> </div>`; }); return ` <div class="jfm-vocab-level-modal" onclick="event.stopPropagation()"> <div class="jfm-settings-header"> <h2>Establecer nivel de vocabulario</h2> <span class="jfm-settings-close-btn">&times;</span> </div> <div class="jfm-vocab-test-modal-lr"> <div class="jfm-vt-left-column"> <div class="jfm-vt-instructions"> A continuación se presentan palabras de dificultad creciente. Haga clic en la última fila donde pueda entender todas las palabras (desplácese para ver todo). </div> <div class="jfm-vt-word-list"> <div class="jfm-vt-selection-line"></div> ${rowsHTML} </div> <div class="jfm-vt-left-column-spacer"></div> </div> <div class="jfm-vt-right-column"> <p class="jfm-vt-example-label">Texto de ejemplo:</p> <div class="jfm-vt-example-text-container">${processedExampleHTML}</div> <div class="jfm-vt-footer"> <button class="jfm-vt-set-level-btn">Establecer nivel de vocabulario</button> </div> </div> </div> </div>`; }
        function updateTranslationSettingsUI() { const method = localStorage.getItem('jfmTranslationMethod') || 'disabled'; const visibilityContainer = document.getElementById('jfm-visibility-option-container'); const batchSizeContainer = document.getElementById('jfm-batch-size-option-container'); if (!visibilityContainer || !batchSizeContainer) return; visibilityContainer.classList.add('jfm-settings-hidden'); batchSizeContainer.classList.add('jfm-settings-hidden'); if (method === 'batch-realtime') { visibilityContainer.classList.remove('jfm-settings-hidden'); batchSizeContainer.classList.remove('jfm-settings-hidden'); } else if (method === 'preload-all') { visibilityContainer.classList.remove('jfm-settings-hidden'); } }

        // Reemplaza handleWordGrouping
        function handleWordGrouping(span) {
            const cueIndex = span.closest('[data-cue-index]').dataset.cueIndex;
            const wordId = span.dataset.wordId; // Usamos el data-attribute que ya existe

            if (temporaryWordGroupIds.has(wordId)) {
                temporaryWordGroupIds.delete(wordId);
            } else {
                const currentGroupSize = Array.from(temporaryWordGroupIds).filter(id => id.startsWith(`${cueIndex}-`)).length;
                if (currentGroupSize < 5) {
                    temporaryWordGroupIds.add(wordId);
                }
            }

            const subsContainer = document.getElementById('jfm-subs-container');
            const scrollPosition = subsContainer ? subsContainer.scrollTop : 0;
            populateSubtitlePanel(allCuesCache, currentVideoWordAnalysis.rawResults);
            if (subsContainer) subsContainer.scrollTop = scrollPosition;
            forceUpdateActiveSubtitleLine(true);
        }

        function toggleTemporaryLearningStatus(word) {
            const wordLower = word.toLowerCase();

            if (temporaryLearningWords.has(wordLower)) {
                temporaryLearningWords.delete(wordLower);
            } else {
                temporaryLearningWords.add(wordLower);
            }

            const subsContainer = document.getElementById('jfm-subs-container');
            const scrollPosition = subsContainer ? subsContainer.scrollTop : 0;

            populateSubtitlePanel(allCuesCache, currentVideoWordAnalysis.rawResults);
            forceUpdateActiveSubtitleLine(true);

            if (subsContainer) subsContainer.scrollTop = scrollPosition;
        }

        function setupKeyboardShortcuts() {
            document.addEventListener('keydown', (e) => {

                if (isSettingsModalOpen) {
                    e.stopImmediatePropagation();
                    return;
                }

                if (dictionaryPopup && dictionaryPopup.style.display !== 'none') {
                    const viewStack = document.getElementById('jfm-dict-view-stack');
                    let keyHandled = false;

                    switch (e.key) {
                        case 'ArrowUp':
                            viewStack.scrollBy({ top: -60, behavior: 'smooth' });
                            keyHandled = true;
                            break;
                        case 'ArrowDown':
                            viewStack.scrollBy({ top: 60, behavior: 'smooth' });
                            keyHandled = true;
                            break;
                        case 'ArrowLeft': case 'ArrowRight':
                            const buttons = Array.from(dictionaryPopup.querySelectorAll('.jfm-dict-button'));
                            const activeTab = dictionaryPopup.querySelector('.jfm-dict-button.active[data-view]');
                            let currentIndex = activeTab ? buttons.indexOf(activeTab) : 0;
                            if (e.key === 'ArrowLeft') { currentIndex = (currentIndex - 1 + buttons.length) % buttons.length; }
                            else { currentIndex = (currentIndex + 1) % buttons.length; }
                            buttons[currentIndex].click();
                            keyHandled = true;
                            break;
                    }
                    if (keyHandled) { e.preventDefault(); e.stopImmediatePropagation(); return; }
                }

                const activeElement = document.activeElement;
                const isTyping = activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA' || activeElement.isContentEditable;
                if (isTyping) return;

                if (e.key === 'Control') { isCtrlPressed = true; e.preventDefault(); }
                const videoElement = document.querySelector('.htmlvideoplayer video, .htmlvideoplayer');

                if (isCtrlPressed && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                    e.preventDefault(); e.stopImmediatePropagation();
                    if (currentWordSpans.length === 0) return;

                    if (e.key === 'ArrowRight') {
                        wordCursorIndex++;
                        if (wordCursorIndex >= currentWordSpans.length) {
                            wordCursorIndex = 0;
                        }
                    } else if (e.key === 'ArrowLeft') {
                        wordCursorIndex--;
                        if (wordCursorIndex < 0) {
                            wordCursorIndex = currentWordSpans.length - 1;
                        }
                    }

                    currentWordSpans.forEach(span => span.classList.remove('keyboard-selected'));
                    if (wordCursorIndex > -1) currentWordSpans[wordCursorIndex].classList.add('keyboard-selected');
                    return;
                }

                if (isCtrlPressed && e.key.toLowerCase() === 'b') {
                    e.preventDefault();
                    e.stopImmediatePropagation();

                    if (wordCursorIndex > -1 && currentWordSpans[wordCursorIndex]) {
                        const selectedSpan = currentWordSpans[wordCursorIndex];
                        const wordToMark = selectedSpan.textContent;

                        toggleTemporaryLearningStatus(wordToMark);

                        const isNowLearning = temporaryLearningWords.has(wordToMark.toLowerCase());
                        selectedSpan.style.backgroundColor = isNowLearning ? 'rgba(82, 148, 226, 0.5)' : 'rgba(255, 82, 82, 0.5)';
                        setTimeout(() => {
                            if (selectedSpan) selectedSpan.style.backgroundColor = '';
                        }, 200);
                    }
                    return;
                }

                let keyHandled = false;
                if (e.ctrlKey && e.key.toLowerCase() === 'e') {
                    const panel = document.getElementById('jfm-side-panel');
                    if (panel) { panel.classList.toggle('visible'); document.body.classList.toggle('lln-panel-visible'); }
                    keyHandled = true;
                } else if (!isCtrlPressed) {
                    if (!videoElement && e.key.toLowerCase() !== 'escape') return;
                    switch (e.key.toLowerCase()) {
                        case 'f': toggleFloatingMode(); keyHandled = false; break;
                        case 'd': case 'arrowright': const nextCueIndex = lastActiveCueIndex + 1; if (nextCueIndex < allCuesCache.length) videoElement.currentTime = allCuesCache[nextCueIndex].startTime; keyHandled = true; break;
                        case 'a': case 'arrowleft': const prevCueIndex = lastActiveCueIndex - 1; if (prevCueIndex >= 0) videoElement.currentTime = allCuesCache[prevCueIndex].startTime; else videoElement.currentTime = 0; keyHandled = true; break;
                        case 's': if (lastActiveCueIndex !== -1) videoElement.currentTime = allCuesCache[lastActiveCueIndex].startTime; keyHandled = true; break;
                        case ' ': case 'w': if (videoElement.paused) videoElement.play(); else videoElement.pause(); keyHandled = true; break;
                        case 'm': videoElement.muted = !videoElement.muted; keyHandled = true; break;
                        case 'arrowup': videoElement.volume = Math.min(1, videoElement.volume + 0.1); keyHandled = true; break;
                        case 'arrowdown': videoElement.volume = Math.max(0, videoElement.volume - 0.1); keyHandled = true; break;
                        case 'r': const cardIcon = document.getElementById('jfm-create-card-icon'); if (cardIcon && cardIcon.classList.contains('visible')) cardIcon.click(); keyHandled = true; break;
                        case 'e': if (wordCursorIndex > -1 && currentWordSpans[wordCursorIndex]) { const selectedSpan = currentWordSpans[wordCursorIndex]; const word = selectedSpan.textContent.toLowerCase(); if (dictionaryPopup.style.display !== 'none' && currentPopupWord === word) { hideDictionaryPopup(); } else { const rect = selectedSpan.getBoundingClientRect(); showDictionaryPopup(word, rect); } } keyHandled = true; break;
                        case 'escape': if (dictionaryPopup.style.display !== 'none') { hideDictionaryPopup(); keyHandled = true; } else if (wordCursorIndex > -1) { currentWordSpans.forEach(span => span.classList.remove('keyboard-selected')); wordCursorIndex = -1; keyHandled = true; } if (document.body.classList.contains('jfm-fullscreen-active')) { toggleFloatingMode(); } break;
                        case 'x': const cueIndexStr = String(lastActiveCueIndex); const wrapper = document.querySelector(`.lln-sentence-wrap[data-cue-index="${cueIndexStr}"]`); if (wrapper) { if (starredCues.has(cueIndexStr)) { starredCues.delete(cueIndexStr); wrapper.classList.remove('starred'); } else { starredCues.add(cueIndexStr); wrapper.classList.add('starred'); } } keyHandled = true; break;
                        case 't': const translationTextEl = document.getElementById('jfm-translation-text'); if (translationTextEl && translationTextEl.classList.contains('blurred')) { isTranslationRevealed = true; translationTextEl.classList.remove('blurred'); translationTextEl.classList.add('revealed'); } keyHandled = true; break;
                    }
                }
                if (keyHandled) { e.preventDefault(); e.stopImmediatePropagation(); }
            }, { capture: true });

            document.addEventListener('keyup', (e) => {
                if (e.key === 'Control') {
                    isCtrlPressed = false;
                    activeWordGroup = []; // Finaliza la construcción del grupo actual
                }
            }, { capture: true });
        }

        function setupPopupWorkaround() {
            const popupObserver = new MutationObserver((mutationsList) => {
                for (const mutation of mutationsList) {
                    if (mutation.type === 'childList') {
                        const addedNode = Array.from(mutation.addedNodes).find(node =>
                            node.nodeType === 1 && (node.classList.contains('actionSheetContainer') || node.classList.contains('dialogContainer'))
                        );
                        if (addedNode) {
                            document.getElementById('jellyfin-green-bar')?.style.setProperty('z-index', '1', 'important');
                            document.getElementById('jfm-side-panel')?.style.setProperty('z-index', '2', 'important');
                        }
                        const removedNode = Array.from(mutation.removedNodes).find(node =>
                            node.nodeType === 1 && (node.classList.contains('actionSheetContainer') || node.classList.contains('dialogContainer'))
                        );
                        if (removedNode) {
                            document.getElementById('jellyfin-green-bar')?.style.setProperty('z-index', '2147483645', 'important');
                            document.getElementById('jfm-side-panel')?.style.setProperty('z-index', '2147483646', 'important');
                        }
                    }
                }
            });
            popupObserver.observe(document.body, { childList: true });
        }

        function updateWordColorsInUI(word, fromClass, toClass, toColor) {
            const wordLower = word.toLowerCase();

            document.querySelectorAll(`.lln-sentence-wrap .${fromClass}`).forEach(span => {
                if (span.textContent.toLowerCase() === wordLower) {
                    span.classList.remove(fromClass);
                    span.classList.add(toClass);
                }
            });

            document.querySelectorAll(`#jfm-active-subtitle-display .${fromClass}`).forEach(span => {
                if (span.textContent.toLowerCase() === wordLower) {
                    span.classList.remove(fromClass);
                    span.classList.add(toClass);
                }
            });

            if (currentVideoWordAnalysis) {
                currentVideoWordAnalysis.rawResults.forEach(result => {
                    const difficultIndex = result.difficult.findIndex(w => w.toLowerCase() === wordLower);
                    if (difficultIndex > -1) {
                        const [movedWord] = result.difficult.splice(difficultIndex, 1);
                        if (!result.learning.find(w => w.toLowerCase() === wordLower)) {
                            result.learning.push(movedWord);
                        }
                    }
                });
            }
        }

        function updateWordColorsAfterMining(wordsToUpdate) {
            if (!currentVideoWordAnalysis) return;

            wordsToUpdate.forEach(word => {
                const wordLower = word.toLowerCase();
                temporaryLearningWords.delete(wordLower); // Quitar de azul temporal

                currentVideoWordAnalysis.rawResults.forEach(result => {
                    result.difficult = (result.difficult || []).filter(w => w.toLowerCase() !== wordLower);
                    result.learning = (result.learning || []).filter(w => w.toLowerCase() !== wordLower);

                    if (!result.mined) result.mined = [];
                    if (!result.mined.find(w => w.toLowerCase() === wordLower)) {
                        result.mined.push(word);
                    }
                });
            });

            // El refresco visual se hace ahora en handleCreateCard
        }

        async function updateWordStatus(word, newStatus) {
            try {
                const response = await fetch(`http://${serverIp}:3000/api/word-status`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ word: word, status: newStatus })
                });
                if (!response.ok) throw new Error('Falló la actualización en el backend');

                console.log(`Palabra '${word}' actualizada a '${newStatus}' en el backend.`);

                setupSubtitleObserver();

                return true;
            } catch (error) {
                console.error("Error al actualizar estado de la palabra:", error);
                showNotification('Error al guardar el estado.', 'error');
                return false;
            }
        }

        function hideDictionaryPopup() { resumeVideoAfterDictionary(); document.body.classList.remove('jfm-dictionary-open'); if (dictionaryPopup) { dictionaryPopup.style.display = 'none'; currentPopupWord = ''; } if (currentlyHighlightedSpan) { currentlyHighlightedSpan.classList.remove('highlighted-word'); currentlyHighlightedSpan = null; } if (wordCursorIndex > -1 && currentWordSpans[wordCursorIndex]) { currentWordSpans[wordCursorIndex].classList.remove('keyboard-selected'); wordCursorIndex = -1; } }

        async function showDictionaryPopup(word, rect, source = 'subtitles') { // Añadimos source
            if (!dictionaryPopup) return;
            pauseVideoForDictionary();
            currentPopupWord = word;
            // --- CAMBIO ---
            positionPopup(rect, source); // Pasamos el source a positionPopup
            // --- FIN CAMBIO ---
            document.body.classList.add('jfm-dictionary-open');
            dictionaryPopup.style.display = 'flex';

            dictionaryPopup.querySelectorAll('.jfm-status-button').forEach(btn => btn.classList.remove('active'));

            const hardButton = dictionaryPopup.querySelector('.jfm-status-button[data-status="hard"]');
            if (temporaryLearningWords.has(word)) {
                if(hardButton) hardButton.classList.add('active');
            }

            renderPopupContent({ isLoading: true, word: word });

            try {
                const [statusRes, dictRes] = await Promise.all([
                    fetch(`http://${serverIp}:3000/api/word-status/${word}`),
                    fetch(`http://${serverIp}:3000/api/dictionary/${word}`)
                ]);

                if (statusRes.ok) {
                    const statusData = await statusRes.json();
                    if (statusData.status === 'known' || statusData.status === 'mined') {
                        const activeBtn = dictionaryPopup.querySelector(`.jfm-status-button[data-status="known"]`);
                        if (activeBtn) activeBtn.classList.add('active');
                    }
                }

                const dictData = await dictRes.json();
                if (dictRes.ok) {
                    wordCache[word] = dictData;
                    if (currentPopupWord === word) renderPopupContent(dictData);
                } else {
                    if (currentPopupWord === word) renderPopupContent({ error: dictData.error, word: word });
                }
            } catch (error) {
                if (currentPopupWord === word) renderPopupContent({ error: "Error de conexión con el servidor.", word: word });
            }
        }

        function getJellyfinVideoElement() {
            return document.querySelector('video.htmlvideoplayer, .htmlvideoplayer video, video');
        }

        function pauseVideoForSettings() {
            const videoElement = getJellyfinVideoElement();
            if (videoElement && typeof videoElement.pause === 'function' && !videoElement.paused) {
                videoElement.pause();
            }
        }

        function pauseVideoForActionMenu() {
            const videoElement = getJellyfinVideoElement();
            if (videoElement && typeof videoElement.pause === 'function' && !videoElement.paused) {
                videoElement.pause();
            }
        }

        function pauseVideoForDictionary() {
            if (localStorage.getItem('jfmPauseOnDictionaryOpen') === 'false') return;

            const videoElement = getJellyfinVideoElement();
            if (videoElement && typeof videoElement.pause === 'function' && !videoElement.paused) {
                dictionaryPausedVideo = true;
                videoElement.pause();
            }
        }

        function resumeVideoAfterDictionary() {
            if (!dictionaryPausedVideo) return;
            dictionaryPausedVideo = false;
            if (localStorage.getItem('jfmResumeAfterDictionaryClose') === 'false') return;

            const videoElement = getJellyfinVideoElement();
            if (videoElement && typeof videoElement.play === 'function' && videoElement.paused) {
                const playPromise = videoElement.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                    playPromise.catch(error => console.warn('No se pudo reanudar el video al cerrar el diccionario:', error));
                }
            }
        }

        function positionPopup(rect, source) {
            const popupWidth = 401;
            const popupHeight = 451;
            const spacing = 15; // Espacio general
            const panelSpacing = 20; // Espacio específico para el panel

            dictionaryPopup.classList.remove('arrow-top', 'arrow-bottom', 'arrow-left');

            if (source === 'panel') {
                // --- LÓGICA NUEVA PARA EL PANEL LATERAL ---
                const panel = document.getElementById('jfm-side-panel');
                if (!panel) return; // Seguridad

                const panelRect = panel.getBoundingClientRect();

                // Posición Horizontal: a la izquierda del panel con un espacio
                let finalLeft = panelRect.left - popupWidth - panelSpacing;

                // Posición Vertical: centrado con el elemento clicado
                let finalTop = rect.top + (rect.height / 2) - (popupHeight / 2);

                // Ajustar si se sale de la pantalla
                const screenHeight = window.innerHeight;
                if (finalTop < spacing) {
                    finalTop = spacing;
                } else if (finalTop + popupHeight > screenHeight - spacing) {
                    finalTop = screenHeight - popupHeight - spacing;
                }

                dictionaryPopup.classList.add('arrow-left');
                dictionaryPopup.style.top = `${finalTop}px`;
                dictionaryPopup.style.left = `${finalLeft}px`;

            } else {
                // --- LÓGICA ANTIGUA PARA EL SUBTÍTULO INFERIOR (SIN CAMBIOS) ---
                let finalTop = rect.top - popupHeight - spacing;
                let finalLeft = rect.left + (rect.width / 2) - (popupWidth / 2);
                const screenWidth = window.innerWidth;

                if (finalLeft < spacing) finalLeft = spacing;
                else if (finalLeft + popupWidth > screenWidth - spacing) finalLeft = screenWidth - popupWidth - spacing;

                if (finalTop < spacing) {
                    finalTop = rect.bottom + spacing;
                    dictionaryPopup.classList.add('arrow-top');
                } else {
                    dictionaryPopup.classList.add('arrow-bottom');
                }
                dictionaryPopup.style.top = `${finalTop}px`;
                dictionaryPopup.style.left = `${finalLeft}px`;
            }
        }
        function renderPopupContent(data) { const dfView = document.getElementById('jfm-dict-view-df'); const reView = document.getElementById('jfm-dict-view-re'); if (!dfView || !reView) return; function highlightWord(sentence, word) { if (!sentence) return ''; const regex = new RegExp(`\\b(${word.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&")})\\b`, 'gi'); return sentence.replace(regex, `<span class="highlight">$1</span>`); } if (data.isLoading) { dfView.innerHTML = `<h1>${data.word}</h1><p style="color: #888; padding: 10px;">Buscando...</p>`; reView.innerHTML = `<p style="color: #888; padding: 10px;">Buscando ejemplos...</p>`; return; } if (data.error) { dfView.innerHTML = `<h1>${currentPopupWord}</h1><p style="color: #888; padding: 10px;">${data.error}</p>`; reView.innerHTML = ``; return; } const defData = data.definitions; if (defData) { let dfHTML = `<h1>${defData.word}`; if (defData.phonetic) dfHTML += `<span class="phonetics">${defData.phonetic}</span>`; if (defData.audioUrl) dfHTML += `<a class="audio-icon" data-audio-src="${defData.audioUrl}" title="Escuchar">🔊</a>`; dfHTML += `</h1>`; defData.meanings.forEach(meaning => { dfHTML += `<div class="part-of-speech">${meaning.partOfSpeech}</div>`; meaning.definitions.forEach((def, index) => { dfHTML += `<div class="def-block"><div class="def-number">${index + 1}.</div><div class="def-text">${def.definition}</div></div>`; if (def.example) { dfHTML += `<div class="def-example">"${highlightWord(def.example, currentPopupWord)}"</div>`; } }); }); dfView.innerHTML = dfHTML; } else { dfView.innerHTML = `<h1>${currentPopupWord}</h1><p style="color: #888; padding: 10px;">No se encontraron definiciones.</p>`; } const reversoData = data.reverso; let reHTML = ''; if (reversoData && reversoData.length > 0) { reversoData.forEach(ex => { reHTML += `<div class="example_item"> <div class="lang_en">${highlightWord(ex.en, currentPopupWord)}</div> <div class="lang_es">${ex.es}</div> </div>`; }); } else { reHTML += `<p style="color: #888; padding: 10px;">No se encontraron ejemplos de Reverso Context.</p>`; } reView.innerHTML = reHTML; }

        function handlePopupClick(e) {
            const audioIcon = e.target.closest('.audio-icon');
            if (audioIcon) {
                e.preventDefault();
                const audioSrc = audioIcon.dataset.audioSrc;
                if (audioSrc) { new Audio(audioSrc).play(); }
                return;
            }

            const statusButton = e.target.closest('.jfm-status-button');
            if (statusButton && currentPopupWord) {
                const wordLower = currentPopupWord.toLowerCase();
                const status = statusButton.dataset.status;

                if (status === 'known') {
                    const isCurrentlyActive = statusButton.classList.contains('active');
                    updateWordStatus(wordLower, isCurrentlyActive ? 'system' : 'known');
                    hideDictionaryPopup();
                } else if (status === 'hard') {
                    toggleTemporaryLearningStatus(currentPopupWord);
                    const isNowLearning = temporaryLearningWords.has(currentPopupWord.toLowerCase());
                    if (isNowLearning) {
                        statusButton.classList.add('active');
                    } else {
                        statusButton.classList.remove('active');
                    }
                }
                return;
            }

            const button = e.target.closest('.jfm-dict-button');
            if (!button) return;

            if (button.dataset.view) {
                const viewId = button.dataset.view;
                dictionaryPopup.querySelectorAll('.jfm-dict-button[data-view]').forEach(btn => btn.classList.remove('active'));
                button.classList.add('active');
                dictionaryPopup.querySelectorAll('.jfm-dict-view').forEach(view => view.classList.remove('active'));
                document.getElementById(`jfm-dict-view-${viewId}`).classList.add('active');
            }
            if (button.dataset.link) {
                const linkId = button.dataset.link;
                const urls = { ca: `https://dictionary.cambridge.org/dictionary/english/${currentPopupWord}`, wr: `https://www.wordreference.com/enes/${currentPopupWord}`, mw: `https://www.merriam-webster.com/dictionary/${currentPopupWord}` };
                if (urls[linkId]) {
                    const popupWidth = 1024, popupHeight = 768;
                    const left = window.screenX + (window.outerWidth - popupWidth) / 2;
                    const top = window.screenY + (window.outerHeight - popupHeight) / 2;
                    window.open(urls[linkId], '_blank', `popup,width=${popupWidth},height=${popupHeight},left=${left},top=${top},resizable,scrollbars`);
                }
            }
        }

        function setupGlobalEventListeners() { document.body.addEventListener('click', (e) => { const fullscreenButton = e.target.closest('.fullscreen.material-icons'); if (fullscreenButton) { console.log("Clic en el botón de pantalla completa detectado por delegación."); toggleFloatingMode(); } }, true); }
        setupGlobalEventListeners();

        function disableNativeSubtitles() {
            const originalFetch = window.fetch;
            window.fetch = function(...args) {
                const url = args[0];
                const options = args[1] || {};

                if (typeof url === 'string' && url.includes('/Items/') && url.includes('/PlaybackInfo')) {
                    try {
                        const originalBody = options.body ? JSON.parse(options.body) : {};
                        const modifiedBody = { ...originalBody, SubtitleStreamIndex: -1 };
                        const newOptions = { ...options, body: JSON.stringify(modifiedBody) };
                        return originalFetch(url, newOptions);
                    } catch (e) {
                        console.error("Error al modificar la petición de PlaybackInfo:", e);
                    }
                }
                return originalFetch(...args);
            };

            const originalGetItem = window.ApiClient.getItem;

            window.ApiClient.getItem = function(...args) {
                const promise = originalGetItem.apply(this, args);

                return promise.then(item => {
                    if (item && item.MediaStreams) {
                        item.MediaStreams = item.MediaStreams.filter(stream => stream.Type !== 'Subtitle');
                    }
                    return item;
                });
            };

            console.log("✅ Interceptor de subtítulos nativos (Nivel 2) activado.");
        }

    })();
}

// --- LÓGICA PARA TODAS LAS PÁGINAS ---

let wordStatusCache = new Map();
let mouseMoveTimer = null;

document.addEventListener('mouseover', (e) => {
    if (e.target.nodeType !== Node.TEXT_NODE || !e.target.textContent.trim()) return;

    clearTimeout(mouseMoveTimer);
    mouseMoveTimer = setTimeout(async () => {
        const range = document.caretRangeFromPoint(e.clientX, e.clientY);
        if (!range) return;

        range.expand('word');
        const word = range.toString().trim().replace(/['.,!?]/g, '');
        if (word.length < 3) return;

        const wordLower = word.toLowerCase();
        let status = wordStatusCache.get(wordLower);

        if (status === undefined) {
            try {
                const response = await fetch(`http://127.0.0.1:3000/api/word-status/${wordLower}`);
                if (!response.ok) return;
                const data = await response.json();
                status = data.status;
                wordStatusCache.set(wordLower, status);
            } catch (e) {
                wordStatusCache.set(wordLower, 'unknown'); // Evitar reintentos
                return;
            }
        }

        if (status === 'mined' || status === 'known') {
            document.body.style.cursor = 'not-allowed';
        }
    }, 150);
});

document.addEventListener('mouseout', (e) => {
    if (document.body.style.cursor === 'not-allowed') {
        document.body.style.cursor = 'default';
    }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "GET_CONTEXT") {
    const selection = window.getSelection();
    if (selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      const node = range.startContainer;

      let contextNode = node;
      while (contextNode && !['P', 'DIV', 'LI', 'BLOCKQUOTE', 'TD', 'H1', 'H2', 'H3'].includes(contextNode.nodeName)) {
        contextNode = contextNode.parentNode;
      }

      const context = contextNode ? contextNode.textContent.trim().replace(/\s+/g, ' ') : request.selectionText;
      sendResponse({ context: context });
    }
    return true; // Para respuesta asíncrona
  }
});
