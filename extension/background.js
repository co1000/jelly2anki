// --- ACCIONES DE AYUDA ---

function getContextAndExecute(tab, selectionText, action) {
  chrome.tabs.sendMessage(tab.id, {
    type: "GET_CONTEXT",
    selectionText: selectionText
  }, (response) => {
    if (chrome.runtime.lastError) {
      console.error(chrome.runtime.lastError.message);
      // Fallback: si no se puede obtener contexto, usar solo la selección
      action(selectionText, selectionText, tab);
      return;
    }
    if (response && response.context) {
      action(selectionText, response.context, tab);
    }
  });
}

function executeAnkiMine(selection, context, tab) {
  chrome.storage.local.get(['webDeckName', 'webTags'], (settings) => {
    fetch('http://127.0.0.1:3000/api/mine-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: selection.trim(),
        context: context,
        sourceUrl: tab.url,
        sourceTitle: tab.title,
        deckName: settings.webDeckName || 'Minar Web',
        tags: (settings.webTags || 'web_mined').split(',').map(t => t.trim()).filter(Boolean)
      })
    }).catch(err => console.error("Error al enviar a backend:", err));
  });
}

// --- LISTENERS DE EVENTOS ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'JFM_BACKEND_REQUEST') return undefined;

  const sourceUrl = sender.url || '';
  let source;
  let target;
  try {
    source = new URL(sourceUrl);
    target = new URL(message.url);
  } catch {
    sendResponse({ error: 'Origen o destino no válido.' });
    return undefined;
  }

  if (!sender.tab || !(source.hostname.includes('jellyfin') || source.port === '8096')) {
    sendResponse({ error: 'El puente local solo está disponible desde Jellyfin.' });
    return undefined;
  }
  if (target.origin !== 'http://127.0.0.1:3000') {
    sendResponse({ error: 'Destino local no permitido.' });
    return undefined;
  }

  fetch(target.href, {
    method: message.method || 'GET',
    headers: message.headers || [],
    body: message.body,
    redirect: 'error'
  }).then(async (response) => {
    sendResponse({
      status: response.status,
      statusText: response.statusText,
      headers: Array.from(response.headers.entries()),
      body: await response.text()
    });
  }).catch((error) => {
    sendResponse({ error: error.message || 'Error al conectar con el backend local.' });
  });
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "ankiWebMiner",
    title: "Minar para Anki",
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "ankiWebMiner" && info.selectionText) {
    getContextAndExecute(tab, info.selectionText, executeAnkiMine);
  }
});
