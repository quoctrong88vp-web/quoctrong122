const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const UPLOADS_DIR = path.join(ROOT, 'images', 'uploads');
const MANIFEST_PATH = path.join(ROOT, 'vip-uploads.json');
const CODES_PATH = path.join(ROOT, 'vip-codes.json');
const BIOS_PATH = path.join(ROOT, 'vip-bios.json');
const INDEX_HTML_PATH = path.join(ROOT, 'index.html');

const BLOCKED_PUBLIC_PATHS = new Set(['/vip-codes.json', '/server.js']);

const MAX_BODY_BYTES = 35 * 1024 * 1024; // 35 MB per image upload
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const IMAGE_EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

function readVipCodes() {
  try {
    if (!fs.existsSync(CODES_PATH)) return {};
    return JSON.parse(fs.readFileSync(CODES_PATH, 'utf8')) || {};
  } catch {
    return {};
  }
}

function isCorrectCodeForPerson(person, code) {
  if (!isValidPersonSlug(person) || typeof code !== 'string') return false;
  const codes = readVipCodes();
  const expected = codes[person];
  return typeof expected === 'string' && expected.length > 0 && code.trim() === expected;
}

function readManifest() {
  try {
    if (!fs.existsSync(MANIFEST_PATH)) return {};
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeManifest(data) {
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

const isValidPersonSlug = (slug) => typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug);

const sseClients = new Map();

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeHtml(str) {
  return String(str)
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

const INDEX_CARD_BIO_REGEX = /(<div class="card-body">\s*<h3>[\s\S]*?<\/h3>\s*<p>)([\s\S]*?)(<\/p>\s*<a\s+href="\.\/vip\/([a-z0-9-]+)\.html")/g;

function extractBiosFromIndexHtml() {
  const bios = {};
  try {
    if (!fs.existsSync(INDEX_HTML_PATH)) return bios;
    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    let match;
    INDEX_CARD_BIO_REGEX.lastIndex = 0;
    while ((match = INDEX_CARD_BIO_REGEX.exec(html)) !== null) {
      const slug = match[4];
      bios[slug] = unescapeHtml(match[2]).trim() || '.';
    }
  } catch {
    // ignore read errors
  }
  return bios;
}

function readBios() {
  const fromHtml = extractBiosFromIndexHtml();
  try {
    if (!fs.existsSync(BIOS_PATH)) return fromHtml;
    const saved = JSON.parse(fs.readFileSync(BIOS_PATH, 'utf8')) || {};
    return { ...fromHtml, ...saved };
  } catch {
    return fromHtml;
  }
}

function writeBios(data) {
  fs.writeFileSync(BIOS_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function updateBioInIndexHtml(person, nextBio) {
  if (!fs.existsSync(INDEX_HTML_PATH)) return false;
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  let updated = false;
  INDEX_CARD_BIO_REGEX.lastIndex = 0;
  const nextHtml = html.replace(INDEX_CARD_BIO_REGEX, (full, prefix, _oldBio, suffix, slug) => {
    if (slug === person) {
      updated = true;
      return `${prefix}${escapeHtml(nextBio)}${suffix}`;
    }
    return full;
  });
  if (updated) {
    fs.writeFileSync(INDEX_HTML_PATH, nextHtml, 'utf8');
  }
  return updated;
}

function appendCardToPersonHtml(person, entry) {
  const htmlPath = path.join(ROOT, 'vip', `${person}.html`);
  if (!fs.existsSync(htmlPath)) return;
  let html = fs.readFileSync(htmlPath, 'utf8');
  if (html.includes(entry.url)) return;

  const cardSnippet =
    `                <div class="vip-photo-card">\n` +
    `                    <img src="${escapeHtml(entry.url)}" alt="${escapeHtml(entry.alt)}">\n` +
    `                </div>\n`;

  const marker = '                <!-- Thêm ảnh mới';
  if (html.includes(marker)) {
    html = html.replace(marker, `${cardSnippet}${marker}`);
  } else {
    const gridEndPattern = /(\s*<\/div>\s*<\/div>\s*<\/main>)/;
    if (!gridEndPattern.test(html)) return;
    html = html.replace(gridEndPattern, `\n${cardSnippet}$1`);
  }
  fs.writeFileSync(htmlPath, html, 'utf8');
}

function removeCardFromPersonHtml(person, targetUrl, targetIndex) {
  const htmlPath = path.join(ROOT, 'vip', `${person}.html`);
  if (!fs.existsSync(htmlPath)) return false;
  const html = fs.readFileSync(htmlPath, 'utf8');
  const cardRegex = /\s*<div class="vip-photo-card">\s*<img\b[^>]*\bsrc="([^"]*)"[^>]*>\s*<\/div>/g;

  let matchIndex = 0;
  let removed = false;
  let match;
  let lastIndex = 0;
  let out = '';

  while ((match = cardRegex.exec(html)) !== null) {
    const cardUrl = match[1];
    const isSameUrl = cardUrl === targetUrl;
    const isExactMatch =
      typeof targetIndex === 'number' && targetIndex >= 0
        ? matchIndex === targetIndex && isSameUrl
        : isSameUrl;

    if (!removed && isExactMatch) {
      out += html.slice(lastIndex, match.index);
      lastIndex = cardRegex.lastIndex;
      removed = true;
    }
    matchIndex += 1;
  }

  if (!removed && typeof targetIndex === 'number') {
    return removeCardFromPersonHtml(person, targetUrl, -1);
  }

  if (!removed) return false;
  out += html.slice(lastIndex);
  fs.writeFileSync(htmlPath, out, 'utf8');
  return true;
}

function broadcastEvent(person, eventName, data) {
  const clients = sseClients.get(person);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const urlPath = decodeURIComponent(reqUrl.pathname).replace(/\\/g, '/');

  if (req.method === 'POST' && urlPath === '/api/verify-code') {
    try {
      const body = await readJsonBody(req);
      const ok = isCorrectCodeForPerson(body.person, body.code);
      sendJson(res, ok ? 200 : 403, { ok });
    } catch {
      sendJson(res, 400, { ok: false, error: 'Dữ liệu không hợp lệ' });
    }
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/vip-events') {
    const person = reqUrl.searchParams.get('person') || '';
    if (!isValidPersonSlug(person)) {
      res.writeHead(400);
      res.end();
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
    });
    res.write(': connected\n\n');

    if (!sseClients.has(person)) sseClients.set(person, new Set());
    const clients = sseClients.get(person);
    clients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        clients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      clients.delete(res);
    });
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/vip-bios') {
    const person = reqUrl.searchParams.get('person') || '';
    const bios = readBios();
    if (person) {
      if (!isValidPersonSlug(person)) {
        sendJson(res, 400, { error: 'Không hợp lệ' });
        return;
      }
      sendJson(res, 200, { person, bio: bios[person] || '.' });
      return;
    }
    sendJson(res, 200, { bios });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/vip-bio') {
    try {
      const body = await readJsonBody(req);
      const { person, code, bio } = body;

      if (!isCorrectCodeForPerson(person, code)) {
        sendJson(res, 403, { error: 'Sai mã code' });
        return;
      }
      if (!isValidPersonSlug(person) || typeof bio !== 'string') {
        sendJson(res, 400, { error: 'Tiểu sử không hợp lệ' });
        return;
      }

      const normalizedBio = bio.trim().slice(0, 500) || '.';
      const bios = readBios();
      bios[person] = normalizedBio;
      writeBios(bios);
      updateBioInIndexHtml(person, normalizedBio);

      broadcastEvent(person, 'bio', { person, bio: normalizedBio });
      broadcastEvent('index', 'bio', { person, bio: normalizedBio });
      sendJson(res, 200, { ok: true, person, bio: normalizedBio });
    } catch {
      sendJson(res, 400, { error: 'Không thể cập nhật tiểu sử' });
    }
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/vip-photos') {
    const person = reqUrl.searchParams.get('person') || '';
    if (!isValidPersonSlug(person)) {
      sendJson(res, 400, { photos: [] });
      return;
    }
    const manifest = readManifest();
    sendJson(res, 200, { photos: Array.isArray(manifest[person]) ? manifest[person] : [] });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/vip-photos') {
    try {
      const body = await readJsonBody(req);
      const { person, code, dataUrl, alt } = body;

      if (!isCorrectCodeForPerson(person, code)) {
        sendJson(res, 403, { error: 'Sai mã code' });
        return;
      }
      if (!isValidPersonSlug(person) || typeof dataUrl !== 'string') {
        sendJson(res, 400, { error: 'Thiếu thông tin ảnh' });
        return;
      }

      const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        sendJson(res, 400, { error: 'Định dạng ảnh không hợp lệ' });
        return;
      }

      const ext = IMAGE_EXT_BY_MIME[match[1].toLowerCase()];
      if (!ext) {
        sendJson(res, 400, { error: 'Chỉ hỗ trợ ảnh JPG, PNG, GIF hoặc WEBP' });
        return;
      }

      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const filename = `${person}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
      const outPath = path.join(UPLOADS_DIR, filename);
      fs.writeFileSync(outPath, Buffer.from(match[2], 'base64'));

      const entry = {
        url: `../images/uploads/${filename}`,
        alt: typeof alt === 'string' && alt.trim() ? alt.trim() : `${person} - Ảnh VIP`,
        createdAt: new Date().toISOString(),
      };

      const manifest = readManifest();
      if (!Array.isArray(manifest[person])) manifest[person] = [];
      manifest[person].push(entry);
      writeManifest(manifest);
      appendCardToPersonHtml(person, entry);
      broadcastEvent(person, 'photo', entry);

      sendJson(res, 201, { photo: entry });
    } catch (err) {
      const status = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(res, status, { error: err.message === 'PAYLOAD_TOO_LARGE' ? 'Ảnh quá lớn' : 'Không thể tải ảnh lên' });
    }
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/vip-photos/delete') {
    try {
      const body = await readJsonBody(req);
      const { person, code, url, index } = body;

      if (!isCorrectCodeForPerson(person, code)) {
        sendJson(res, 403, { error: 'Sai mã code' });
        return;
      }
      if (!isValidPersonSlug(person) || typeof url !== 'string' || !url.trim()) {
        sendJson(res, 400, { error: 'Thiếu thông tin ảnh cần xóa' });
        return;
      }

      const normalizedTarget = url.trim();
      const removedHtml = removeCardFromPersonHtml(person, normalizedTarget, Number.isInteger(index) ? index : -1);

      const manifest = readManifest();
      let removedManifest = false;
      if (Array.isArray(manifest[person])) {
        const before = manifest[person].length;
        manifest[person] = manifest[person].filter((item) => item.url !== normalizedTarget);
        removedManifest = manifest[person].length !== before;
        if (removedManifest) writeManifest(manifest);
      }

      if (!removedHtml && !removedManifest) {
        sendJson(res, 404, { error: 'Không tìm thấy ảnh cần xóa' });
        return;
      }

      if (normalizedTarget.startsWith('../images/uploads/')) {
        const fileName = path.basename(normalizedTarget);
        const fileOnDisk = path.resolve(UPLOADS_DIR, fileName);
        if (fileOnDisk.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(fileOnDisk)) {
          const stillUsedInManifest = Object.values(readManifest()).some(
            (arr) => Array.isArray(arr) && arr.some((item) => item.url === normalizedTarget)
          );
          if (!stillUsedInManifest) {
            try { fs.unlinkSync(fileOnDisk); } catch {}
          }
        }
      }

      broadcastEvent(person, 'delete', { url: normalizedTarget, index: Number.isInteger(index) ? index : -1 });
      sendJson(res, 200, { ok: true, url: normalizedTarget });
    } catch {
      sendJson(res, 400, { error: 'Không thể xóa ảnh' });
    }
    return;
  }

  if (BLOCKED_PUBLIC_PATHS.has(urlPath.toLowerCase())) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const relativePath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.resolve(ROOT, relativePath);

  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.code === 'ENOENT' ? 'Not Found' : 'Internal Server Error');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

function start(port) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port !== 0) {
      start(port < 3010 ? port + 1 : 0);
    } else {
      console.error(err);
      process.exit(1);
    }
  });
  server.listen(port, '0.0.0.0', () => {
    const addr = server.address();
    console.log(`Server running at http://0.0.0.0:${addr.port}`);
  });
}

start(3000);
