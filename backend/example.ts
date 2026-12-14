import { node, type BoardDocument } from './model.ts'
export function exampleDocument(): BoardDocument {
  return {
    schemaVersion: 4, version: 0, nextId: 7, history: [], receipts: [], log: [],
    board: {
      title: '玛甘比 · 雨庭的失控仪式',
      nodes: [
        node('ritual', 'clock', '仪式失控', 0, 0, 4, 6, 'crisis', '每次局势推进增加一格；填满后魔力泄漏增加两格。'),
        node('leak', 'clock', '魔力泄漏', 400, 0, 3, 6, 'crisis', '达到五格时，封印下的秘密将向所有人揭露。'),
        node('sealed', 'note', '封印破裂 · 实验体苏醒', 800, 0, 0, 4, 'crisis', '一团披着雨幕的魔法生命脱离封印，正在寻找自己的名字。', true),
        node('evacuation', 'clock', '组织学生撤离', 0, 330, 1, 4, 'goal', '玩家可以认领协助。所有人安全之后，GM 将时钟推进至完成。'),
        node('repair', 'clock', '稳定法阵', 400, 330, 2, 4, 'goal', '修复完成后，同时暂停仪式失控与魔力泄漏。'),
        node('supplies', 'resource', '魔力水晶', 800, 330, 3, 6, 'neutral', '雨庭最后的法力储备。'),
      ],
      edges: [
        { id: 'rule-1', source: 'ritual', target: 'leak', label: '填满时 · 泄漏 +2', event: 'complete', action: 'advance', amount: 2 },
        { id: 'rule-2', source: 'leak', target: 'sealed', label: '达到 5 格 · 公开秘密', event: 'threshold', threshold: 5, action: 'reveal' },
        { id: 'rule-3', source: 'repair', target: 'ritual', label: '修复完成 · 暂停危机', event: 'complete', action: 'pause' },
        { id: 'rule-4', source: 'repair', target: 'leak', label: '修复完成 · 暂停泄漏', event: 'complete', action: 'pause' },
      ],
    },
  }
}

