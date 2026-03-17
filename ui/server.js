const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);
const ROOT_DIR = path.resolve(__dirname, '..');
const INDEX_PATH = path.join(__dirname, 'index.html');

const jobs = new Map();

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function broadcast(job, payload) {
  job.history.push(payload);
  if (job.history.length > 500) {
    job.history.shift();
  }
  for (const client of job.clients) {
    client.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

function streamChildOutput(job, stream, chunk) {
  const text = chunk.toString('utf8');
  broadcast(job, { type: 'log', stream, text, at: new Date().toISOString() });
}

function startMigration(options) {
  const jobId = randomUUID();
  const job = { id: jobId, status: 'running', history: [], clients: new Set() };
  jobs.set(jobId, job);

  const args = [path.join(ROOT_DIR, 'bin', 'slite2confluence.js')];
  if (options.dryRun) args.push('--dry-run');
  if (options.recursive) args.push('--recursive');
  if (!options.applyConversion) args.push('--no-convert');
  if (options.bypassDuplicateError) args.push('--bypass-duplicate-error');
  if (options.confluenceCloudId) args.push('--confluence-cloud-id', options.confluenceCloudId);
  args.push(options.sliteUrl, options.confluenceUrl);

  const child = spawn(process.execPath, args, {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      SLITE_TOKEN: options.sliteToken,
      CONFLUENCE_TOKEN: options.confluenceToken,
      CONFLUENCE_EMAIL: options.confluenceEmail,
    },
  });
  job.child = child;

  broadcast(job, {
    type: 'status',
    status: 'started',
    command: `node ${args.join(' ')}`,
    at: new Date().toISOString(),
  });

  child.stdout.on('data', (chunk) => streamChildOutput(job, 'stdout', chunk));
  child.stderr.on('data', (chunk) => streamChildOutput(job, 'stderr', chunk));
  child.on('error', (error) => {
    broadcast(job, { type: 'error', text: error.message, at: new Date().toISOString() });
  });
  child.on('close', (code, signal) => {
    job.status = 'finished';
    broadcast(job, {
      type: 'status',
      status: 'finished',
      code,
      signal,
      at: new Date().toISOString(),
    });

    setTimeout(() => {
      const latest = jobs.get(jobId);
      if (!latest || latest.status !== 'finished' || latest.clients.size > 0) return;
      jobs.delete(jobId);
    }, 5 * 60 * 1000);
  });

  return jobId;
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
      if (raw.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function validateInputs(body) {
  const required = ['sliteToken', 'confluenceToken', 'confluenceEmail', 'sliteUrl', 'confluenceUrl'];
  for (const key of required) {
    if (typeof body[key] !== 'string' || body[key].trim() === '') {
      return `${key} is required`;
    }
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/') {
    const html = fs.readFileSync(INDEX_PATH, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/start') {
    try {
      const body = await parseJsonBody(req);
      const error = validateInputs(body);
      if (error) {
        sendJson(res, 400, { error });
        return;
      }

      const jobId = startMigration({
        sliteToken: body.sliteToken.trim(),
        confluenceToken: body.confluenceToken.trim(),
        confluenceEmail: body.confluenceEmail.trim(),
        confluenceCloudId: typeof body.confluenceCloudId === 'string' ? body.confluenceCloudId.trim() : '',
        sliteUrl: body.sliteUrl.trim(),
        confluenceUrl: body.confluenceUrl.trim(),
        dryRun: Boolean(body.dryRun),
        recursive: Boolean(body.recursive),
        applyConversion: body.applyConversion !== false,
        bypassDuplicateError: Boolean(body.bypassDuplicateError),
      });
      sendJson(res, 200, { jobId });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/events/')) {
    const jobId = decodeURIComponent(url.pathname.replace('/api/events/', ''));
    const job = jobs.get(jobId);
    if (!job) {
      sendJson(res, 404, { error: 'Unknown job id' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('\n');

    job.clients.add(res);
    for (const event of job.history) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      job.clients.delete(res);
    });
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`Slite2Confluence UI available at http://${HOST}:${PORT}`);
});
