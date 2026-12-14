<script setup lang="ts">
import { computed, ref } from 'vue'
import type { NodeKind, Tone } from '../../shared/types'
import Icon from '../ui/Icon.vue'
import { kindIcon, kindLabel, defaultTitle } from './labels'

export type Creation = { nodeType: NodeKind; tone?: Tone; segments?: number; items?: string[]; seconds?: number; title?: string }
const props = defineProps<{ kind: 'clock' | 'create'; uploads: boolean; canPaste: boolean; busy: boolean; full?: boolean }>()
const hidden = defineModel<boolean>('hidden', { default: false })
const emit = defineEmits<{ create: [c: Creation]; image: []; paste: []; relation: [] }>()
const segments = ref(6)
const form = ref<'task' | 'choice' | 'timer'>()
const title = ref(''), items = ref(''), seconds = ref(300)
const tones: [Tone, string][] = [['crisis', '危机时钟'], ['goal', '目标时钟'], ['neutral', '普通时钟']]
const quick = ['person', 'sticky', 'text', 'group'] as const
const lines = computed(() => items.value.split('\n').map(s => s.trim()).filter(Boolean))
const valid = computed(() => form.value !== 'choice' || lines.value.length >= 2)
function open(kind: 'task' | 'choice' | 'timer') {
  form.value = kind
  title.value = ''
  items.value = ''
  seconds.value = kind === 'choice' ? 300 : 600
}
function submit() {
  if (!form.value || !valid.value) return
  emit('create', { nodeType: form.value, title: title.value.trim() || defaultTitle[form.value], items: lines.value, seconds: seconds.value })
}
const presets = [[60, '1 分'], [300, '5 分'], [600, '10 分'], [1800, '30 分']] as const
</script>
<template>
  <div class="create-menu">
    <label class="toggle-row small" @click.stop>
      <Icon :name="hidden?'eyeOff':'eye'" :size="16"/><span>仅 GM</span>
      <input v-model="hidden" type="checkbox" role="switch" class="switch-input" aria-label="仅 GM"/>
      <i class="switch" aria-hidden="true"/>
    </label>

    <template v-if="kind==='clock'">
      <div class="chips" role="group" aria-label="格数">
        <button v-for="s in [4,6,8,12]" :key="s" type="button" class="chip" :aria-pressed="segments===s" @click="segments=s">{{ s }} 格</button>
      </div>
      <button v-for="[tone,label] in tones" :key="tone" type="button" class="menu-row" :class="tone" :disabled="busy"
        @click="emit('create',{nodeType:'clock',tone,segments})">
        <span class="kind-badge" :class="tone"><Icon name="clock" :size="16"/></span>{{ label }}
      </button>
    </template>

    <form v-else-if="form" class="create-form" @submit.prevent="submit">
      <div class="form-head">
        <button type="button" class="ib" aria-label="返回" @click="form=undefined"><Icon name="chevronLeft" :size="18"/></button>
        <b>{{ kindLabel[form] }}</b>
      </div>
      <label class="field">名称<input v-model="title" maxlength="60" :placeholder="defaultTitle[form]" autofocus/></label>
      <label v-if="form!=='timer'" class="field">{{ form==='task'?'子任务':'选项' }}（每行一项）<textarea v-model="items" rows="4" :required="form==='choice'"/></label>
      <div v-if="form!=='task'" class="field">
        <span>时长</span>
        <div class="chips">
          <button v-for="[s,l] in presets" :key="s" type="button" class="chip" :aria-pressed="seconds===s" @click="seconds=s">{{ l }}</button>
        </div>
        <input v-model.number="seconds" type="number" min="1" max="2592000" aria-label="时长（秒）"/>
      </div>
      <button class="btn primary wide" :disabled="busy || !valid">创建</button>
    </form>

    <template v-else>
      <div class="tile-grid">
        <template v-if="full">
          <button v-for="[tone,label] in tones" :key="tone" type="button" class="tile" :disabled="busy" @click="emit('create',{nodeType:'clock',tone,segments})">
            <Icon name="clock" :size="20" :class="tone"/><span>{{ label }}</span>
          </button>
          <button v-for="k in (['resource','note'] as const)" :key="k" type="button" class="tile" :disabled="busy" @click="emit('create',{nodeType:k})">
            <Icon :name="kindIcon[k]!" :size="20"/><span>{{ kindLabel[k] }}</span>
          </button>
        </template>
        <button v-for="k in (['task','choice','timer'] as const)" :key="k" type="button" class="tile" :disabled="busy" @click="open(k)">
          <Icon :name="kindIcon[k]!" :size="20"/><span>{{ kindLabel[k] }}</span>
        </button>
        <button v-for="k in quick" :key="k" type="button" class="tile" :disabled="busy" @click="emit('create',{nodeType:k})">
          <Icon :name="kindIcon[k]!" :size="20"/><span>{{ kindLabel[k] }}</span>
        </button>
        <button v-if="uploads" type="button" class="tile" :disabled="busy" @click="emit('image')"><Icon name="image" :size="20"/><span>图片</span></button>
        <button type="button" class="tile" :disabled="busy" @click="emit('relation')"><Icon name="relation" :size="20"/><span>关系</span></button>
        <button type="button" class="tile" :disabled="busy || !canPaste" @click="emit('paste')"><Icon name="copy" :size="20"/><span>粘贴</span></button>
      </div>
    </template>
  </div>
</template>
