class Accessor
{
    constructor(tooOld)
    {
        this.cache = [];
        this.tooOld = tooOld;
    }

    async GetJSON(url)
    {
        try
        {
            const now = Date.now();

            let tryCache = this.cache[url];
            if (tryCache != null)
            {
                const age = now - tryCache.time;
                if (age < this.tooOld)
                {
                    return tryCache.getJSON();
                }
            }

            let response = await fetch(url);
            let text = await response.text();

            let newCache = new CacheItem(text);
            this.cache[url] = newCache;

            this.lastTime = newCache.time;
            return newCache.getJSON();
        }
        catch (e)
        {
            return [];
        }
    }

    
}

class CacheItem
{
    constructor(text)
    {
        this.string = text;
        this.time = Date.now();
    }

    getJSON()
    {
        // The pages are built as HTML, and anyone at the venue may have typed the names in them.
        return JSON.parse(this.string, (key, value) => typeof value === 'string' ? escapeHTML(value) : value);
    }
}

function escapeHTML(text)
{
    return text.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
}

// For text that is drawn rather than put in the page.
function unescapeHTML(text)
{
    return text.replace(/&#(\d+);/g, (match, code) => String.fromCharCode(code));
}
