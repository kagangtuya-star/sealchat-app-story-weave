import type { NodeKind, Tone } from '../../shared/types'
import type { IconName } from '../ui/icons'

export const kindLabel: Partial<Record<NodeKind, string>> = {
  clock: '时钟', resource: '资源', note: '信息卡', task: '任务', choice: '选择投票', timer: '计时器',
  person: '人物', sticky: '便签', text: '文本', group: '分组框', image: '图片',
  pen: '笔迹', highlight: '荧光笔', rect: '矩形', ellipse: '圆形', arrow: '箭头',
}
export const kindIcon: Partial<Record<NodeKind, IconName>> = {
  clock: 'clock', resource: 'resource', note: 'note', task: 'task', choice: 'choice', timer: 'timer',
  person: 'person', sticky: 'sticky', text: 'text', group: 'group', image: 'image',
  pen: 'pen', highlight: 'highlight', rect: 'rect', ellipse: 'ellipse', arrow: 'arrow',
}
export const toneLabel: Record<Tone, string> = { crisis: '危机', goal: '目标', neutral: '时钟' }
// Default names for one-click creation; the title becomes editable in place right after.
export const defaultTitle: Partial<Record<NodeKind, string>> = {
  resource: '新资源', note: '新信息卡', person: '新人物', sticky: '便签', text: '文本', group: '分组', task: '新任务', choice: '新投票', timer: '新计时',
}
export const clockTitle: Record<Tone, string> = { crisis: '新危机', goal: '新目标', neutral: '新时钟' }
