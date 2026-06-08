const net = require('net');
const fs = require('fs');
const path = require('path');

// ─────────────────────────────────────────────
// PART 1: MIME TYPES
// Maps file extensions to the "type" header browsers need
// ─────────────────────────────────────────────
const MIME_TYPES = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

function getMimeType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return MIME_TYPES[ext] || 'application/octet-stream';
}

// ─────────────────────────────────────────────
// PART 2: PARSE INCOMING REQUEST
// Turns raw text bytes into a nice object
// ─────────────────────────────────────────────
function parseRequest(rawData) {
    const request = rawData.toString();
    const [headerSection, body] = request.split('\r\n\r\n');
    const lines = headerSection.split('\r\n');
    const [method, fullPath, version] = lines[0].split(' ');

    const [urlPath, queryString] = fullPath.split('?');
    const query = {};
    if (queryString) {
        queryString.split('&').forEach(param => {
            const [key, value] = param.split('=');
            query[decodeURIComponent(key)] = decodeURIComponent(value || '');
        });
    }

    const headers = {};
    for (let i = 1; i < lines.length; i++) {
        const colonIndex = lines[i].indexOf(':');
        if (colonIndex > 0) {
            const key = lines[i].slice(0, colonIndex).toLowerCase().trim();
            const value = lines[i].slice(colonIndex + 1).trim();
            headers[key] = value;
        }
    }

    // Try to parse body as JSON automatically
    let parsedBody = body;
    try {
        if (headers['content-type'] && headers['content-type'].includes('application/json')) {
            parsedBody = JSON.parse(body);
        }
    } catch (e) {}

    return { method, path: urlPath, query, headers, body: parsedBody, version };
}

// ─────────────────────────────────────────────
// PART 3: RESPONSE HELPER
// Gives you a nice res.json(), res.send(), res.status() API
// ─────────────────────────────────────────────
function createResponse(socket) {
    let statusCode = 200;
    let statusText = 'OK';
    const headers = { 'Connection': 'close' };

    const statusTexts = {
        200: 'OK', 201: 'Created', 400: 'Bad Request',
        403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error'
    };

    const res = {
        status(code) {
            statusCode = code;
            statusText = statusTexts[code] || 'Unknown';
            return res; // allows chaining: res.status(404).json(...)
        },
        set(key, value) {
            headers[key] = value;
            return res;
        },
        json(data) {
            const body = JSON.stringify(data, null, 2);
            headers['Content-Type'] = 'application/json';
            headers['Content-Length'] = Buffer.byteLength(body);
            let response = `HTTP/1.1 ${statusCode} ${statusText}\r\n`;
            for (const [k, v] of Object.entries(headers)) response += `${k}: ${v}\r\n`;
            response += '\r\n' + body;
            socket.end(response);
        },
        send(text) {
            headers['Content-Type'] = 'text/plain';
            headers['Content-Length'] = Buffer.byteLength(text);
            let response = `HTTP/1.1 ${statusCode} ${statusText}\r\n`;
            for (const [k, v] of Object.entries(headers)) response += `${k}: ${v}\r\n`;
            response += '\r\n' + text;
            socket.end(response);
        },
        html(htmlString) {
            headers['Content-Type'] = 'text/html';
            headers['Content-Length'] = Buffer.byteLength(htmlString);
            let response = `HTTP/1.1 ${statusCode} ${statusText}\r\n`;
            for (const [k, v] of Object.entries(headers)) response += `${k}: ${v}\r\n`;
            response += '\r\n' + htmlString;
            socket.end(response);
        }
    };

    return res;
}

// ─────────────────────────────────────────────
// PART 4: STATIC FILE SERVER
// Serves files from a folder (like images, HTML pages)
// ─────────────────────────────────────────────
function serveStatic(staticDir, req, socket) {
    const filePath = path.join(staticDir, req.path);
    const resolvedPath = path.resolve(filePath);
    const resolvedDir = path.resolve(staticDir);

    // Security: block "../../../etc/passwd" style attacks
    if (!resolvedPath.startsWith(resolvedDir)) {
        const res = createResponse(socket);
        res.status(403).send('Access denied');
        return true;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const mimeType = getMimeType(filePath);
        const fileContent = fs.readFileSync(filePath);
        let response = `HTTP/1.1 200 OK\r\n`;
        response += `Content-Type: ${mimeType}\r\n`;
        response += `Content-Length: ${fileContent.length}\r\n`;
        response += `Connection: close\r\n`;
        response += '\r\n';
        socket.write(response);
        socket.end(fileContent);
        return true; // signal: we handled it
    }

    return false; // signal: file not found, keep looking
}

// ─────────────────────────────────────────────
// PART 5: ROUTER
// Lets you define routes like router.get('/path', handler)
// ─────────────────────────────────────────────
function createRouter() {
    const routes = { GET: [], POST: [], PUT: [], DELETE: [] };

    function addRoute(method, routePath, handler) {
        const paramNames = [];
        const regexPath = routePath.replace(/:([^/]+)/g, (_, name) => {
            paramNames.push(name);
            return '([^/]+)';
        });
        routes[method].push({
            regex: new RegExp(`^${regexPath}$`),
            paramNames,
            handler
        });
    }

    function match(method, urlPath) {
        const methodRoutes = routes[method] || [];
        for (const route of methodRoutes) {
            const m = urlPath.match(route.regex);
            if (m) {
                const params = {};
                route.paramNames.forEach((name, i) => { params[name] = m[i + 1]; });
                return { handler: route.handler, params };
            }
        }
        return null;
    }

    return {
        get: (p, h) => addRoute('GET', p, h),
        post: (p, h) => addRoute('POST', p, h),
        put: (p, h) => addRoute('PUT', p, h),
        delete: (p, h) => addRoute('DELETE', p, h),
        match
    };
}

// ─────────────────────────────────────────────
// PART 6: YOUR ACTUAL ROUTES (the creative part!)
// ─────────────────────────────────────────────
const router = createRouter();

router.get('/api/hello', (req, res) => {
    res.json({ message: 'Hello, World!', timestamp: new Date().toISOString() });
});

router.get('/api/users/:id', (req, res) => {
    res.json({ id: req.params.id, name: 'User ' + req.params.id });
});

router.post('/api/users', (req, res) => {
    const { name, email } = req.body;
    res.status(201).json({ id: Date.now(), name, email, created: true });
});

const jokes = [
    { setup: "Why do programmers prefer dark mode?", punchline: "Because light attracts bugs!" },
    { setup: "Why did the developer go broke?", punchline: "Because he used up all his cache!" },
    { setup: "What do you call 8 hobbits?", punchline: "A hobbyte!" },
    { setup: "Why do Java developers wear glasses?", punchline: "Because they don't C#!" },
    { setup: "How many programmers does it take to change a light bulb?", punchline: "None, that's a hardware problem!" }
];

router.get('/api/joke', (req, res) => {
    const randomJoke = jokes[Math.floor(Math.random() * jokes.length)];
    res.json(randomJoke);
});

// ─────────────────────────────────────────────
// PART 7: THE TCP SERVER — the engine that runs everything
// ─────────────────────────────────────────────
const server = net.createServer((socket) => {
    socket.on('data', (data) => {
        try {
            const req = parseRequest(data);
            const res = createResponse(socket);

            // 1. Try to serve static files from ./public
            if (serveStatic('./public', req, socket)) return;

            // 2. Try to match a route
            const matched = router.match(req.method, req.path);
            if (matched) {
                req.params = matched.params;
                matched.handler(req, res);
                return;
            }

            // 3. Nothing matched → 404
            res.status(404).json({ error: 'Route not found', path: req.path });

        } catch (err) {
            console.error('Error handling request:', err);
            socket.end('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\nSomething broke.');
        }
    });

    socket.on('error', (err) => {
        console.error('Socket error:', err.message);
    });
});

server.listen(3000, () => {
    console.log('🚀 Server running at http://localhost:3000');
});