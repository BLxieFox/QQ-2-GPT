/* Dispatcher for GET /login/<token>/...: control panel (WebUI) at the root, QR login page under /login. */
import type http from 'node:http';
import { loginPages } from './login-page.js';
import { webuiPages } from './webui.js';

export async function servePages(sub: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  if (sub === '/login' || sub.startsWith('/login/')) {
    return loginPages(sub.slice('/login'.length) || '/', req, res);
  }
  return webuiPages(sub, req, res);
}
