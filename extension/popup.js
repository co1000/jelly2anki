document.addEventListener('DOMContentLoaded', () => {
    const toggleSwitch = document.getElementById('toggleSwitch');
    const webDeckName = document.getElementById('webDeckName');
    const webTags = document.getElementById('webTags');
    const aiPrompt = document.getElementById('aiPrompt');
    const saveSettingsBtn = document.getElementById('saveSettingsBtn');
    const statusMessage = document.getElementById('statusMessage');

    const DEFAULT_AI_PROMPT = "Explica el significado de la palabra o frase \"{word}\" en el contexto de la siguiente oración: \"{context}\". Proporciona una definición simple en español, un sinónimo en inglés y una oración de ejemplo original en inglés.";

    // Cargar todas las configuraciones guardadas
    chrome.storage.local.get(['jfm_isEnabled', 'webDeckName', 'webTags', 'aiPrompt'], (result) => {
        toggleSwitch.checked = result.jfm_isEnabled !== false;
        webDeckName.value = result.webDeckName || 'Minar Web';
        webTags.value = result.webTags || 'web_mined';
        aiPrompt.value = result.aiPrompt || DEFAULT_AI_PROMPT;
    });

    // Guardar el estado del interruptor de Jellyfin
    toggleSwitch.addEventListener('change', () => {
        const isEnabled = toggleSwitch.checked;
        chrome.storage.local.set({ 'jfm_isEnabled': isEnabled }, () => {
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                const activeTab = tabs[0];
                if (activeTab && (activeTab.url.includes('jellyfin') || activeTab.url.includes('8096'))) {
                    chrome.tabs.reload(activeTab.id);
                }
            });
        });
    });

    // Guardar el resto de las configuraciones con el botón
    saveSettingsBtn.addEventListener('click', () => {
        const settings = {
            webDeckName: webDeckName.value.trim(),
            webTags: webTags.value.trim(),
            aiPrompt: aiPrompt.value.trim()
        };

        chrome.storage.local.set(settings, () => {
            statusMessage.textContent = '¡Guardado!';
            setTimeout(() => { statusMessage.textContent = ''; }, 2000);
        });
    });
});
