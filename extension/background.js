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

// En extension/background.js
// --- REEMPLAZA ESTA FUNCIÓN COMPLETA ---
async function executeAiAnalysis(selection, context, tab) {
  try {
    const settings = await chrome.storage.local.get(['aiPrompt', 'chatGptTabId']);
    const DEFAULT_AI_PROMPT = "Explica la palabra \"{word}\" en el contexto de: \"{context}\".";
    const promptTemplate = settings.aiPrompt || DEFAULT_AI_PROMPT;
    const finalPrompt = promptTemplate
      .replace('{word}', selection.trim())
      .replace('{context}', context);

    // --- INICIO DE LA NUEVA LÓGICA DE PORTAPAPELES ---
    // 1. Copiar el prompt al portapapeles
    await chrome.scripting.executeScript({
      target: { tabId: tab.id }, // Se ejecuta en la pestaña activa para tener permiso
      func: (promptToCopy) => {
        navigator.clipboard.writeText(promptToCopy);
      },
      args: [finalPrompt]
    });
    // --- FIN DE LA NUEVA LÓGICA DE PORTAPAPELES ---

    let tabId = settings.chatGptTabId;
    let tabExists = false;

    if (tabId) {
      try {
        await chrome.tabs.get(tabId);
        tabExists = true;
      } catch (error) {
        await chrome.storage.local.remove('chatGptTabId');
        tabExists = false;
      }
    }

    if (tabExists) {
      // La pestaña existe, solo la traemos al frente.
      await chrome.tabs.update(tabId, { active: true });
      const updatedTab = await chrome.tabs.get(tabId);
      await chrome.windows.update(updatedTab.windowId, { focused: true });
    } else {
      // La pestaña no existe, la creamos.
      const newTab = await chrome.tabs.create({ url: "https://chatgpt.com/" });
      await chrome.storage.local.set({ chatGptTabId: newTab.id });
    }
  } catch (error) {
    console.error("Error al ejecutar análisis con IA:", error);
  }
}
// --- FIN DEL REEMPLAZO ---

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
  chrome.contextMenus.create({
    id: "aiAnalyzer",
    title: "Analizar con IA",
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "ankiWebMiner" && info.selectionText) {
    getContextAndExecute(tab, info.selectionText, executeAnkiMine);
  } else if (info.menuItemId === "aiAnalyzer" && info.selectionText) {
    getContextAndExecute(tab, info.selectionText, executeAiAnalysis);
  }
});
