<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { themes,presets,type BoardSnapshot,type SceneOp,type BoardContent } from '../../shared/types'
import { picture } from '../canvas/export'

const props=defineProps<{board:BoardSnapshot;busy:boolean;change:(op:SceneOp,version:number)=>Promise<boolean>;readScene:<T>(input:object)=>Promise<T>}>()
const emit=defineEmits<{browse:[id:string];close:[]}>()
const library=computed(()=>props.board.library||[])
const active=computed(()=>library.value.filter(e=>e.kind==='scene'))
const others=computed(()=>active.value.filter(e=>e.id!==props.board.sceneId))
const name=ref(''),theme=ref(props.board.theme),source=ref('blank'),replacement=ref('')
const gate=ref(''),resource=ref(''),json=ref(''),png=ref(''),problem=ref('')
const preview=shallowRef<{board:BoardContent;theme:string}>()
const file=shallowRef<unknown>(),confirm=ref(false),waiting=ref(false)
const version=props.board.version
const stale=computed(()=>version!==props.board.version)
const selected=computed(()=>library.value.find(e=>e.id===source.value))
const sections=['新建与恢复','场景管理','共享资源','导出']
const section=ref(sections[0]),sceneName=ref(props.board.title),saveName=ref('')
const archives=computed(()=>library.value.filter(s=>s.kind==='archive'))
function clear() {
  file.value=preview.value=undefined
  confirm.value=false
  problem.value=json.value=png.value=''
}
async function run(op:SceneOp) {
  if (await props.change(op,version)) emit('close')
}
async function inspect(input?:File) {
  clear()
  waiting.value=true
  try {
    if (input) {
      if (input.size>110*1024) throw Error('存档超过 110 KiB')
      file.value=JSON.parse(await input.text())
      if (!file.value) throw Error('无效存档')
    }
    preview.value=await props.readScene({type:'preview',source:source.value,file:file.value})
  } catch(e:any) { problem.value=e.message||'无法读取存档' }
  finally { waiting.value=false }
}
async function output(type:'public'|'full'|'png') {
  clear()
  waiting.value=true
  try {
    const data=await props.readScene<{board:BoardContent}>({type:type==='full'?'full':'public'})
    if (type==='png') png.value=picture(data.board)
    else json.value=JSON.stringify(data)
  } catch(e:any) { problem.value=e.message||'无法导出' }
  finally { waiting.value=false }
}
function link() {
  const [source,node]=resource.value.split('/')
  void run({type:'link',source,node,gate:gate.value})
}
</script>
<template>
  <p v-if="stale" role="alert">场景已更新，请关闭后重新确认。</p>
  <fieldset :disabled="busy||waiting||stale">
    <div class="current">
      <div><small>正在编辑 · {{ board.nodes.length }} 个节点 · {{ board.edges.length }} 条连线</small><b>{{ board.title }}</b></div>
      <button v-if="board.live!==board.sceneId" class="btn primary" @click="run({type:'publish'})">切幕至当前场景</button>
      <span v-else>公开中</span>
    </div>
    <div class="scene-list" aria-label="场景列表">
      <button v-for="s in active" :key="s.id" class="scene-row" :aria-pressed="s.id===board.sceneId" @click="s.id!==board.sceneId && emit('browse',s.id)">
        <span>{{ s.name }}</span><small v-if="s.id===board.live">公开</small>
      </button>
    </div>
    <nav aria-label="场景操作">
      <button v-for="item in sections" :key="item" class="section-tab" :aria-pressed="section===item" @click="section=item">{{ item }}</button>
    </nav>
    <section v-show="section===sections[0]">
      <label>新场景名称<input v-model.trim="name" aria-label="场景或存档名称" maxlength="64" placeholder="使用来源名称"/></label>
      <label>模板或快照<select v-model="source" @change="clear">
        <option v-for="s in presets" :key="s.id" :value="s.id">{{ s.name }}</option>
        <option v-for="s in library.filter(s=>['snapshot','template'].includes(s.kind))" :key="s.id" :value="s.id">{{ s.kind==='snapshot'?'快照':'模板' }} · {{ s.name }}</option>
      </select></label>
      <button @click="inspect()">预览</button>
      <label>导入 JSON<input type="file" accept=".json,application/json" @change="inspect(($event.target as HTMLInputElement).files?.[0])"/></label>
      <template v-if="preview">
        <p>{{ preview.board.title }} · {{ themes[preview.theme as keyof typeof themes] }} · {{ preview.board.nodes.length }} 个节点 · {{ preview.board.edges.length }} 条连线</p>
        <p class="titles">{{ preview.board.nodes.map(n=>n.title).join('、') }}</p>
        <button class="btn primary" @click="run(file?{type:'import',file,name}:{type:'create',source,name})">{{ file?'导入为副本':'新建场景' }}</button>
        <template v-if="!file && selected?.kind==='snapshot'">
          <button v-if="!confirm" @click="confirm=true">替换当前场景</button>
          <template v-else>
            <p>将替换「{{ board.title }}」的 {{ board.nodes.length }} 个节点、{{ board.edges.length }} 条连线及授权，清空撤销记录并保留替换前快照。{{ board.live===board.sceneId?'立即影响所有席位。':'' }}</p>
            <button @click="run({type:'replace',source,confirmed:true})">确认替换场景</button>
            <button @click="confirm=false">取消</button>
          </template>
        </template>
      </template>
    </section>
    <section v-show="section===sections[1]">
      <label>场景名称<input v-model.trim="sceneName" maxlength="64"/></label>
      <label>默认主题<select v-model="theme"><option v-for="(label,k) in themes" :key="k" :value="k">{{ label }}</option></select></label>
      <button class="btn primary" :disabled="!sceneName" @click="run({type:'rename',name:sceneName,theme})">保存名称与主题</button>
      <label>副本或存档名称<input v-model.trim="saveName" maxlength="64" :placeholder="board.title"/></label>
      <div class="commands">
        <button @click="run({type:'copy',name:saveName})">复制场景</button>
        <button :disabled="!saveName" @click="run({type:'snapshot',name:saveName})">保存快照</button>
        <button :disabled="!saveName" @click="run({type:'template',name:saveName})">另存模板</button>
      </div>
      <details>
      <summary>归档与恢复（{{ archives.length }}）</summary>
      <label v-if="board.live===board.sceneId">替代公开场景<select v-model="replacement"><option value="">请选择</option><option v-for="s in others" :key="s.id" :value="s.id">{{ s.name }}</option></select></label>
      <button class="btn danger" :disabled="board.live===board.sceneId && !replacement" @click="run({type:'archive',replacement})">归档当前场景</button>
      <button v-for="s in archives" :key="s.id" @click="run({type:'restore',source:s.id})">恢复 · {{ s.name }}</button>
      </details>
    </section>
    <section v-show="section===sections[2]">
      <small v-if="!others.some(s=>s.resources?.length)">其他场景暂无可引用的资源</small>
      <label>来源<select v-model="resource"><optgroup v-for="s in others" :key="s.id" :label="s.name"><option v-for="n in s.resources" :key="n.id" :value="s.id+'/'+n.id">{{ n.title }}</option></optgroup></select></label>
      <label>同时需要可见的本幕资源<select v-model="gate"><option v-for="n in board.nodes.filter(n=>n.type==='resource')" :key="n.id" :value="n.id">{{ n.title }}</option></select></label>
      <button :disabled="!resource||!gate" @click="link">添加引用</button>
      <button v-if="board.resources?.length" @click="run({type:'unlink'})">解除本幕全部引用</button>
    </section>
    <section v-if="section===sections[3]">
      <div class="commands">
        <button @click="output('public')">公开 JSON</button>
        <button @click="output('png')">公开 PNG</button>
      </div>
      <button class="btn danger" @click="output('full')">完整备份 JSON（含秘密与授权）</button>
      <template v-if="json">
        <textarea aria-label="导出内容" readonly :value="json" @focus="($event.target as HTMLTextAreaElement).select()"/>
        <a download="story-weave.json" :href="'data:application/json;charset=utf-8,'+encodeURIComponent(json)">下载 JSON</a>
      </template>
      <template v-if="png"><img :src="png" alt="公开画板"/><a download="story-weave.png" :href="png">下载 PNG</a></template>
      <p v-if="png||json">下载受限时可复制文本或保存图片。</p>
    </section>
    <p v-if="problem" role="alert">{{ problem }}</p>
  </fieldset>
</template>
<style scoped>
fieldset,section,details[open]{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0;border:0;padding:0;margin:0;overflow-wrap:anywhere}
.current,.commands,.scene-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.current,.scene-row{justify-content:space-between}
.current b{display:block;margin-top:4px}
small,.titles{color:var(--sub)}
.current>span,.scene-row small{color:var(--accent);font-size:12px}
.commands button{flex:1 0 auto}
.scene-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:4px;max-height:130px;overflow:auto}
.scene-row{padding:8px 10px;border-radius:var(--r-sm);text-align:left;background:var(--field)}
.scene-row[aria-pressed=true]{background:var(--accent-soft);color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
nav{display:grid;grid-template-columns:1.3fr 1fr 1fr .65fr;border-bottom:1px solid var(--line-soft)}
.section-tab{padding:10px 0;border-bottom:2px solid transparent;color:var(--sub);font-size:13px;transition:color .12s,border-color .12s}
.section-tab[aria-pressed=true]{border-color:var(--accent);color:var(--accent);font-weight:650}
.section-tab:hover,.scene-row:hover{background:var(--hover)}
.titles{max-height:96px;overflow:auto}
.btn{white-space:normal;height:auto;min-height:34px}
@media(max-width:360px){nav{grid-template-columns:1fr 1fr}}
summary{cursor:pointer;padding-block:8px}
img,select,input{max-width:100%}
a{color:inherit}
</style>
