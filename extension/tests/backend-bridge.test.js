const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const extensionDir = path.resolve(__dirname, '..');
const readExtensionFile = (name) => fs.readFileSync(path.join(extensionDir, name), 'utf8');

function loadBackground(fetchImpl) {
    let messageListener;
    const chrome = {
        runtime: {
            onMessage: { addListener: (listener) => { messageListener = listener; } },
            onInstalled: { addListener: () => {} },
            lastError: null
        },
        contextMenus: {
            create: () => {},
            onClicked: { addListener: () => {} }
        }
    };
    vm.runInNewContext(readExtensionFile('background.js'), {
        chrome,
        URL,
        fetch: fetchImpl,
        console
    });
    return messageListener;
}

function sendMessage(listener, message, sender) {
    return new Promise((resolve) => {
        const keepChannelOpen = listener(message, sender, resolve);
        if (keepChannelOpen !== true) resolve(null);
    });
}

test('background proxies only Jellyfin requests to the local backend', async () => {
    const calls = [];
    const listener = loadBackground(async (...args) => {
        calls.push(args);
        return {
            status: 202,
            statusText: 'Accepted',
            headers: new Map([['content-type', 'application/json']]),
            text: async () => '{"ok":true}'
        };
    });

    const result = await sendMessage(listener, {
        type: 'JFM_BACKEND_REQUEST',
        url: 'http://127.0.0.1:3000/api/sentences',
        method: 'POST',
        headers: [['content-type', 'application/json']],
        body: '{"content":"hello"}'
    }, {
        tab: { id: 1 },
        url: 'https://jellyfin.example/web/index.html'
    });

    assert.equal(result.status, 202);
    assert.equal(result.body, '{"ok":true}');
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'http://127.0.0.1:3000/api/sentences');
    assert.equal(calls[0][1].redirect, 'error');
});

test('background rejects messages from non-Jellyfin pages', async () => {
    let fetchCount = 0;
    const listener = loadBackground(async () => { fetchCount += 1; });
    const result = await sendMessage(listener, {
        type: 'JFM_BACKEND_REQUEST',
        url: 'http://127.0.0.1:3000/api/config'
    }, { tab: { id: 1 }, url: 'https://example.com/' });

    assert.match(result.error, /solo está disponible desde Jellyfin/);
    assert.equal(fetchCount, 0);
});

test('background rejects destinations other than the exact local API origin', async () => {
    let fetchCount = 0;
    const listener = loadBackground(async () => { fetchCount += 1; });
    const result = await sendMessage(listener, {
        type: 'JFM_BACKEND_REQUEST',
        url: 'http://127.0.0.1.evil.example:3000/api/config'
    }, { tab: { id: 1 }, url: 'http://127.0.0.1:8096/web/' });

    assert.match(result.error, /Destino local no permitido/);
    assert.equal(fetchCount, 0);
});

test('content bridge proxies backend requests but leaves other fetches alone', async () => {
    const sent = [];
    const originalFetch = async () => new Response('page response');
    const window = {
        location: {
            host: 'jellyfin.example',
            port: '',
            href: 'https://jellyfin.example/web/'
        },
        fetch: originalFetch
    };
    const chrome = {
        runtime: {
            sendMessage: async (message) => {
                sent.push(message);
                return {
                    status: 200,
                    statusText: 'OK',
                    headers: [['content-type', 'application/json']],
                    body: '{"ok":true}'
                };
            }
        }
    };
    vm.runInNewContext(readExtensionFile('backend_bridge.js'), {
        window,
        chrome,
        URL,
        Request,
        Headers,
        Response,
        TypeError
    });

    const backendResponse = await window.fetch('http://127.0.0.1:3000/api/config');
    assert.deepEqual(await backendResponse.json(), { ok: true });
    assert.equal(sent.length, 1);

    const pageResponse = await window.fetch('https://jellyfin.example/api/Items');
    assert.equal(await pageResponse.text(), 'page response');
    assert.equal(sent.length, 1);
});
