import http from 'http';
import https from 'https';

const ADK_PORT = 3001;
const PROXY_PORT = process.env.PORT || 8080;

const PATCH_SCRIPT = `
<script>
(function() {
  const _fetch = window.fetch.bind(window);
  window.fetch = function(input, init) {
    if (typeof input === 'string') {
      input = input.replace(/http:\\/\\/localhost:(30[0-9]{2})/, window.location.origin + '/__adk__/$1');
    } else if (input instanceof Request) {
      const url = input.url.replace(/http:\\/\\/localhost:(30[0-9]{2})/, window.location.origin + '/__adk__/$1');
      input = new Request(url, input);
    }
    return _fetch(input, init);
  };
})();
</script>
`;

function proxyRequest(req, res, targetPort) {
  const options = {
    hostname: 'localhost',
    port: targetPort,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: `localhost:${targetPort}` },
  };

  const proxyReq = http.request(options, (proxyRes) => {
    const contentType = proxyRes.headers['content-type'] || '';
    const isHTML = contentType.includes('text/html');

    if (isHTML) {
      let body = '';
      proxyRes.setEncoding('utf8');
      proxyRes.on('data', (chunk) => { body += chunk; });
      proxyRes.on('end', () => {
        const patched = body.replace('<head>', '<head>' + PATCH_SCRIPT);
        const headers = { ...proxyRes.headers };
        delete headers['content-length'];
        headers['content-length'] = Buffer.byteLength(patched, 'utf8');
        res.writeHead(proxyRes.statusCode, headers);
        res.end(patched);
      });
    } else {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    }
  });

  proxyReq.on('error', (err) => {
    res.writeHead(502);
    res.end(`Proxy error: ${err.message}`);
  });

  req.pipe(proxyReq);
}

const server = http.createServer((req, res) => {
  // Route /__adk__/<port>/... to the correct ADK port
  const adkMatch = req.url.match(/^\/__adk__\/(\d+)(\/.*)?$/);
  if (adkMatch) {
    const port = parseInt(adkMatch[1]);
    req.url = adkMatch[2] || '/';
    proxyRequest(req, res, port);
    return;
  }

  // All other requests go to the main ADK dev console
  proxyRequest(req, res, ADK_PORT);
});

// Upgrade WebSocket connections
server.on('upgrade', (req, socket, head) => {
  const targetPort = ADK_PORT;
  const proxyReq = http.request({
    hostname: 'localhost',
    port: targetPort,
    path: req.url,
    method: req.method,
    headers: req.headers,
  });

  proxyReq.on('upgrade', (proxyRes, proxySocket) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\n');
    proxyRes.headers && Object.entries(proxyRes.headers).forEach(([k, v]) => {
      socket.write(`${k}: ${v}\r\n`);
    });
    socket.write('\r\n');
    proxySocket.pipe(socket);
    socket.pipe(proxySocket);
  });

  proxyReq.on('error', () => socket.destroy());
  proxyReq.end();
});

server.listen(PROXY_PORT, '0.0.0.0', () => {
  console.log(`ADK Proxy running on port ${PROXY_PORT} → localhost:${ADK_PORT}`);
});
