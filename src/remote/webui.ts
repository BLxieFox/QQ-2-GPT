/* Serves the static WebUI HTML (assets/webui.html) under /login/<token>/; data comes from the JSON API. */
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { projectRoot } from '../env-file.js';

const PAGE_FILE = path.join(projectRoot, 'assets', 'webui.html');

export async function webuiPages(sub: string, _req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  if (sub === '/' || sub === '' || sub === '/index.html') {
    let html: string;
    try {
      html = fs.readFileSync(PAGE_FILE, 'utf8');
    } catch (e) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`WebUI page missing: ${PAGE_FILE} (${(e as Error).message})`);
      return true;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(html);
    return true;
  }
  return false;
}
