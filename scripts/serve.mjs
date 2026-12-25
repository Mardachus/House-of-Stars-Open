// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Optional: try the House on your own computer with `npm run serve`,
// then open http://localhost:8080. Serves this folder only.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,join,normalize} from 'node:path';
const root=new URL('..',import.meta.url).pathname;
const types={'.html':'text/html','.js':'text/javascript','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.json':'application/json'};
createServer(async(req,res)=>{
  const path=normalize(decodeURIComponent(new URL(req.url,'http://x').pathname)).replace(/^([.][.][/\\])+/,'');
  const file=join(root,path.endsWith('/')?path+'index.html':path);
  if(!file.startsWith(root)||/[/\\][.]/.test(path)){res.writeHead(404).end();return;}
  try{res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));}
  catch{res.writeHead(404).end('Not found');}
}).listen(8080,'127.0.0.1',()=>console.log('House of Stars at http://localhost:8080'));
