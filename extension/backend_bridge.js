(() => {
    const isJellyfinPage = window.location.host.includes('jellyfin') || window.location.port === '8096';
    if (!isJellyfinPage) return;

    const pageFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
        const requestUrl = input instanceof Request ? input.url : String(input);
        const target = new URL(requestUrl, window.location.href);
        if (target.origin !== 'http://127.0.0.1:3000') {
            return pageFetch(input, init);
        }

        const requestHeaders = new Headers(input instanceof Request ? input.headers : undefined);
        new Headers(init.headers).forEach((value, key) => requestHeaders.set(key, value));
        const requestBody = init.body ?? (input instanceof Request ? await input.clone().text() : undefined);
        const result = await chrome.runtime.sendMessage({
            type: 'JFM_BACKEND_REQUEST',
            url: target.href,
            method: init.method || (input instanceof Request ? input.method : 'GET'),
            headers: Array.from(requestHeaders.entries()),
            body: requestBody
        });

        if (!result || result.error) {
            throw new TypeError(result?.error || 'No se pudo conectar con el backend local.');
        }
        return new Response(result.body || null, {
            status: result.status,
            statusText: result.statusText,
            headers: result.headers
        });
    };
})();
