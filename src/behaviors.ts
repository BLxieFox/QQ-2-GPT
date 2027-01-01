const sections: Record<string,string[]> = {
  '接收会话': ['主人私聊','其他私聊','群聊','私聊戳一戳','群聊戳一戳'],
  '内置回复': ['对话记忆','分段发送','回发本轮图片','发送图库图片','生成图片','修改图片','模型总结空间动态'],
  '模型主动操作': ['主动戳一戳','提议电脑操作','读取空间动态','提议发说说'],
  '主人指令': ['state','log','help','reset','电脑','空间','发说说','戳我'].map(v => '/' + v),
  '电脑操作': ['系统状态','磁盘空间','Node版本','计算器','记事本','文件管理器'],
};
export const behaviors = Object.entries(sections).flatMap(([group, names]) =>
  names.map(name => ({ group, name, id: 'ai:' + name })));
export function allowed(name: string, env = process.env) {
  return !(env.QQ_BEHAVIOR_BLOCKS || '').split(',').includes(name);
}
export function receive(chat: string, owner: boolean, interaction: unknown, env = process.env) {
  const group = chat.startsWith('group:');
  return allowed(group ? '群聊' : owner ? '主人私聊' : '其他私聊', env) &&
    (!interaction || allowed(group ? '群聊戳一戳' : '私聊戳一戳', env));
}
