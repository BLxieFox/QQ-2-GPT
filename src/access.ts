/* Access control: owner QQ, user/group whitelists for both inbound events and outbound actions. */
import { settings } from './config.js';

let allowAllUsers = false;
let allowAllGroups = false;
let owners = new Set<string>();
let users = new Set<string>();
let groups = new Set<string>();
/** Groups the account has been removed from (notice.group_decrease kick_me); cleared when it rejoins or reconnects. */
const kickedGroups = new Set<string>();

function rebuildPolicy(): void {
  allowAllUsers = settings.userWhitelist.includes('*');
  allowAllGroups = settings.groupWhitelist.includes('*');
  owners = new Set(settings.ownerQQ.filter((x) => x !== '*'));
  users = new Set(settings.userWhitelist.filter((x) => x !== '*'));
  groups = new Set(settings.groupWhitelist.filter((x) => x !== '*'));
}
rebuildPolicy();

const key = (v: unknown) => String(v ?? '').trim();
const QQ_ID = /^\d{5,12}$/;

function normalizeList(value: unknown, allowStar: boolean, label: string): string[] {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[\s,;，；]+/);
  const out: string[] = [];
  for (const item of raw) {
    const token = String(item ?? '').trim();
    if (!token) continue;
    if (token === '*') {
      if (allowStar) { if (!out.includes('*')) out.push('*'); }
      continue;
    }
    if (!QQ_ID.test(token)) throw new Error(`${label}: "${token}" 不是合法的 QQ/群号（5-12 位数字）`);
    if (!out.includes(token)) out.push(token);
  }
  return out;
}

export interface PolicyUpdate {
  ownerQQ?: unknown;
  userWhitelist?: unknown;
  groupWhitelist?: unknown;
}

/**
 * Validate and apply a policy change at runtime (WebUI). Missing fields keep their current value.
 * Throws an Error with a readable message when a list contains an invalid entry.
 */
export function applyPolicy(next: PolicyUpdate): void {
  const ownerQQ = next.ownerQQ === undefined ? settings.ownerQQ : normalizeList(next.ownerQQ, false, 'QQ_OWNER_QQ（主人 QQ）');
  const userWhitelist = next.userWhitelist === undefined ? settings.userWhitelist : normalizeList(next.userWhitelist, true, 'QQ_USER_WHITELIST（用户白名单）');
  const groupWhitelist = next.groupWhitelist === undefined ? settings.groupWhitelist : normalizeList(next.groupWhitelist, true, 'QQ_GROUP_WHITELIST（群白名单）');
  settings.ownerQQ = ownerQQ;
  settings.userWhitelist = userWhitelist;
  settings.groupWhitelist = groupWhitelist;
  rebuildPolicy();
}

export const isOwnerQQ = (qq: unknown): boolean => {
  const id = key(qq);
  return !!id && owners.has(id);
};

/** Whether a QQ number may be addressed in private chat (owner counts as allowed). */
export const isUserAllowed = (qq: unknown): boolean => {
  const id = key(qq);
  if (!id) return false;
  return allowAllUsers || isOwnerQQ(id) || users.has(id);
};

export const isGroupAllowed = (gid: unknown): boolean => {
  const id = key(gid);
  if (!id) return false;
  return allowAllGroups || groups.has(id);
};

export const isGroupKicked = (gid: unknown): boolean => kickedGroups.has(key(gid));

/** Track "the bot itself was removed from / added back to a group" notices. */
export function noteGroupMembership(e: any, selfId?: number | string): void {
  if (e?.post_type !== 'notice') return;
  const gid = key(e.group_id);
  if (!gid) return;
  const self = key(selfId ?? e.self_id);
  const isSelf = !!self && (key(e.user_id) === self || (e.sub_type === 'kick_me' && (!e.user_id || key(e.user_id) === self)));
  if (e.notice_type === 'group_decrease' && (e.sub_type === 'kick_me' || isSelf)) kickedGroups.add(gid);
  else if (e.notice_type === 'group_increase' && isSelf) kickedGroups.delete(gid);
}

/** Forget runtime membership marks (called when the OneBot connection is re-established). */
export function resetGroupMembership(): void {
  kickedGroups.clear();
}

export function policySummary() {
  return {
    owner_qq: [...owners],
    user_whitelist: allowAllUsers ? ['*'] : [...users],
    group_whitelist: allowAllGroups ? ['*'] : [...groups],
    kicked_groups: [...kickedGroups],
    allow_all_users: allowAllUsers,
    allow_all_groups: allowAllGroups,
    rules: 'Private chats are allowed for QQ_USER_WHITELIST plus the owner QQ. Groups are allowed only when listed in QQ_GROUP_WHITELIST. An empty list denies that chat kind entirely; "*" allows every QQ / every group.',
  };
}

/** Inbound gate: drop events whose chat is not whitelisted. */
export function eventAllowed(e: any): boolean {
  const type = e?.post_type;
  if (type === 'meta_event') return true;
  if (type === 'message' || type === 'message_sent') {
    if (e.group_id) return isGroupAllowed(e.group_id) && !isGroupKicked(e.group_id);
    const peer = e.message_type === 'private' && (e.post_type === 'message_sent' || e.user_id === e.self_id) && e.target_id ? e.target_id : e.user_id;
    return isUserAllowed(peer);
  }
  if (e.group_id) return isGroupAllowed(e.group_id);
  if (e.user_id) return isUserAllowed(e.user_id);
  return false;
}

/**
 * Outbound gate applied to every OneBot action.
 * A group id in the params binds the action to the group whitelist; otherwise a user id
 * (sender/target/friend) binds it to the private whitelist.
 */
export function checkActionPolicy(action: string, params: Record<string, any> = {}): string | undefined {
  const p = params ?? {};
  if (p.group_id !== undefined && p.group_id !== null && p.group_id !== '') {
    if (isGroupKicked(p.group_id)) return `action ${action} denied: the account was removed from group ${p.group_id} (你已被移出群聊); rejoin the group first`;
    if (!isGroupAllowed(p.group_id)) return `action ${action} denied: group ${p.group_id} is not in QQ_GROUP_WHITELIST`;
    return undefined;
  }
  if (action === 'send_msg' && p.message_type === 'group') {
    return `action ${action} denied: group ${p.group_id ?? '(none)'} is not in QQ_GROUP_WHITELIST`;
  }
  const uid = p.user_id ?? p.target_id ?? p.friend_id;
  if (uid !== undefined && uid !== null && uid !== '') {
    if (!isUserAllowed(uid)) return `action ${action} denied: QQ ${uid} is not in QQ_USER_WHITELIST and is not the owner`;
    return undefined;
  }
  return undefined;
}

/** Post-check for message records fetched by id (get_msg / history). */
export function checkMessagePolicy(m: any, selfId?: number): string | undefined {
  if (!m) return undefined;
  if (m.group_id) {
    if (!isGroupAllowed(m.group_id)) return `message ${m.message_id ?? ''} denied: group ${m.group_id} is not in QQ_GROUP_WHITELIST`;
    return undefined;
  }
  const isSelf = (m.self_id !== undefined && String(m.user_id) === String(m.self_id))
    || (selfId !== undefined && String(m.user_id) === String(selfId));
  const peer = isSelf && m.target_id ? m.target_id : (m.user_id ?? m.target_id);
  if (peer === undefined || peer === null || peer === '') return undefined;
  if (!isUserAllowed(peer)) return `message ${m.message_id ?? ''} denied: QQ ${peer} is not in QQ_USER_WHITELIST and is not the owner`;
  return undefined;
}
