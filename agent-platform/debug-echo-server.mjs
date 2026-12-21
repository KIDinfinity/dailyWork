import http from 'http';

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    console.log(`\n=== ${req.method} ${req.url} ===`);
    console.log('Headers:', JSON.stringify(req.headers, null, 2));
    console.log('Body:', body.substring(0, 500));
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: body.substring(0, 500)
    }, null, 2));
  });
});

server.listen(9999, () => {
  console.log('Echo server listening on port 9999');
});
