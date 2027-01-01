import { randomInt } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { statfs } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eventAllowed, isOwnerQQ } from '../access.js';
import { onebot, type OneBotEvent } from '../onebot.js';
import { syncStdioSettings } from '../stdio-settings.js';
import { replySettings } from '../agent-settings.js';
import { allowed } from '../behaviors.js';
import { defineTool, enabled, getTool, s } from './registry.js';

const programs = ['计算器', '记事本', '文件管理器'];
const commands = ['系统状态', '磁盘空间', 'Node版本', ...programs];
type Proposal = { kind: 'desktop' | 'post'; value: string; expires: number; code: string; self: number; audience: number };
const pending = new Map<number, Proposal>();
const pokes = new Map<string, number>();
const processed = new WeakSet<OneBotEvent>();

async function desktop(value: string) {
  if (value === '系统状态') return [os.type(), os.arch(), '运行 ' + Math.floor(os.uptime() / 60) + ' 分钟',
    '可用内存 ' + (os.freemem() / 2 ** 30).toFixed(1) + ' GB'].join(' · ');
  if (value === '磁盘空间') {
    const disk = await statfs(os.homedir());
    return '主目录所在磁盘可用 ' + (disk.bavail * disk.bsize / 2 ** 30).toFixed(1) + ' GB';
  }
  if (value === 'Node版本') {
    const result = await promisify(execFile)(process.execPath, ['--version'], { shell: false, windowsHide: true, timeout: 5000, env: {} });
    return 'Node.js ' + result.stdout.trim();
  }
  const index = programs.indexOf(value);
  if (index < 0) throw new Error('未知操作');
  const win = process.env.SystemRoot || 'C:\\Windows';
  const mac = process.platform === 'darwin';
  const files = process.platform === 'win32'
    ? [path.join(win, 'System32', 'calc.exe'), path.join(win, 'System32', 'notepad.exe'), path.join(win, 'explorer.exe')]
    : ['/usr/bin/gnome-calculator', '/usr/bin/gedit', '/usr/bin/nautilus'];
  const file = mac ? '/usr/bin/open' : files[index];
  const args = mac ? ['-a', ['Calculator', 'TextEdit', 'Finder'][index]] : [];
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['SystemRoot','WINDIR','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','HOME','LANG',
    'DISPLAY','WAYLAND_DISPLAY','XAUTHORITY','XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, { shell: false, stdio: 'ignore', env, cwd: os.homedir() });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
  return '已向桌面请求打开' + value;
}

function isOwnerDM(e: OneBotEvent) {
  return e.post_type === 'message' && e.message_type === 'private' && !e.group_id &&
    isOwnerQQ(e.user_id) && !!e.self_id && Number(e.self_id) !== Number(e.user_id) &&
    (e.sub_type === undefined || e.sub_type === 'friend');
}
function available(name: string) {
  const tool = getTool(name);
  if (!tool || !enabled(tool)) throw new Error('工具未启用：' + name);
  return tool;
}
async function tell(id: number, text: string) {
  available('send_text');
  if (!isOwnerQQ(id)) return;
  await onebot.call('send_msg', { message_type: 'private', user_id: id, message: [{ type: 'text', data: { text } }] });
}
export function clearProposals() { pending.clear(); }

async function approve(e: OneBotEvent) {
  if (!pending.size || e.post_type !== 'message' || e.group_id) return;
  const plain = typeof e.message === 'string' ? e.message :
    Array.isArray(e.message) && e.message.every((s: any) => s.type === 'text') ? e.message.map((s: any) => s.data.text).join('') : '';
  const match = /^\/(确认|取消)\s+(\d{6})$/.exec(plain.trim());
  if (!match) return;
  syncStdioSettings();
  const id = Number(e.user_id);
  const task = pending.get(id);
  if (!task || !isOwnerDM(e) || task.self !== Number(e.self_id) || task.code !== match[2]) return;
  pending.delete(id);
  const opts = replySettings(process.env);
  if (match[1] === '取消') return tell(id, '已取消。');
  if (Date.now() >= task.expires || (task.kind === 'desktop' ? !opts.desktop || !allowed(task.value) :
      !opts.zone_post || task.audience !== opts.zone_visibility)) return tell(id, '授权已过期或设置已改变，请重新发起。');
  available('assistant_action');
  let result: string;
  try {
    if (task.kind === 'desktop') result = await desktop(task.value);
    else {
      await available('send_qzone_msg').handler({ content: task.value, ugc_right: task.audience });
      result = 'QQ 空间接口已接受发布请求。';
    }
  } catch { result = '未能确认操作成功，请检查本机应用或 OneBot 支持情况。请勿重复发布。'; }
  await tell(id, result);
}

export function feedSummary(data: any): string {
  const rows = [data, data?.feeds, data?.items, data?.list, data?.data?.feeds, data?.data].find(Array.isArray);
  if (!rows) throw new Error('空间接口未返回可识别的动态列表');
  return rows.slice(0, 5).map((row: any, i: number) => {
    const body = [row?.content?.text, row?.content, row?.text, row?.summary, row?.msg].find(x => typeof x === 'string');
    return (i + 1) + '. ' + (body || '图片或无文字动态').replace(/\s+/g, ' ').slice(0, 160);
  }).join('\n') || '暂无动态。';
}

export function registerAssistantActions() {
  onebot.on('event', (e: OneBotEvent) => { void approve(e).catch(() => console.warn('Owner confirmation could not be completed')); });
  defineTool({
    name: 'assistant_action', category: 'chat',
    description: 'Use seq of a recent incoming event. poke targets its sender only. In owner private messages only: feed returns text, desktop and post request approval via QQ. Never approve on behalf of the owner.',
    inputSchema: s.obj({ seq: s.int('Incoming event seq'), kind: s.enum(['poke','feed','desktop','post'], 'Action'),
      value: s.str('Post text or exactly one of ' + commands.join('、')) }, ['seq','kind']),
    handler: async ({ seq, kind, value }) => {
      const e = onebot.events.find(x => x._seq === seq);
      const self = Number(e?.self_id);
      const id = Number(e?.user_id);
      if (!e || !id || !self || self === id || self !== Number(onebot.selfId) || !eventAllowed(e) ||
          !Number.isFinite(e.time) || Math.abs(Date.now() / 1000 - Number(e.time)) > 120 || processed.has(e)) throw new Error('无效、过期或已处理的消息');
      const opts = replySettings(process.env);
      if (kind === 'poke') {
        const received = e.post_type === 'notice' && e.notice_type === 'notify' && e.sub_type === 'poke' &&
          Number(e.target_id) === self && opts.poke;
        if (!opts.poke_send || (e.group_id && opts.group_mode === 'off') || (!received && e.post_type !== 'message'))
          throw new Error('未允许戳一戳');
        const key = String(e.group_id || 0) + ':' + id;
        if (Date.now() - (pokes.get(key) || 0) < 15000) throw new Error('戳一戳冷却中');
        processed.add(e);
        if (pokes.size >= 2000) pokes.delete(pokes.keys().next().value!);
        pokes.set(key, Date.now());
        await available('poke').handler({ user_id: id, group_id: e.group_id });
        return { poked: true };
      }
      if (!isOwnerDM(e)) throw new Error('只允许主人好友私聊');
      if (kind === 'feed' && opts.zone_read) {
        processed.add(e);
        return { summary: feedSummary(await available('get_qzone_feeds').handler({ count: 5, include_html: false })) };
      }
      if (typeof value !== 'string' || !value.trim() || value.length > 500 || /[\x00-\x09\x0b-\x1f\u202a-\u202e\u2066-\u2069]/.test(value))
        throw new Error('请提供 1–500 字符的纯文本');
      if (kind === 'post' && /[\u200b-\u200f\u2060-\u2069\ufeff]/.test(value)) throw new Error('正文含隐藏字符，请改为普通文字');
      const label = opts.zone_visibility === 4 ? '好友可见' : '仅自己可见';
      if (kind === 'post' && opts.zone_post) available('send_qzone_msg');
      else if (kind !== 'desktop' || !opts.desktop || !commands.includes(value) || !allowed(value)) throw new Error('权限未开启或操作未支持');
      const old = pending.get(id);
      if (old && old.expires > Date.now()) throw new Error('已有待确认操作，请先处理或等待过期');
      const code = String(randomInt(100000, 1000000));
      processed.add(e);
      const task = { kind, value, code, self, expires: Date.now() + 60000, audience: opts.zone_visibility };
      pending.set(id, task);
      try {
        await tell(id, (kind === 'desktop' ? '电脑操作：' + value : '发布说说（' + label + '）\n「' + value + '」') +
          '\n60 秒内单独回复 /确认 ' + code + ' 或 /取消 ' + code);
      } catch (err) { pending.delete(id); throw err; }
      return { pending: true, expires_seconds: 60 };
    },
  });
}
