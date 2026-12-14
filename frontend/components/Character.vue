<script setup lang="ts">
import {ref} from 'vue'
import type {ChannelEmbedClient} from '@sealchat/channel-app-sdk'
import {characterLabel} from '../session/character.ts'
const props=defineProps<{cards:ChannelEmbedClient['characterCard'];bound?:string}>()
const emit=defineEmits<{bind:[id:string]}>()
const options=ref<{id:string;name:string}[]>([])
const selected=ref(''),name=ref(''),error=ref(''),busy=ref(false)
async function load(id?:string) {
  busy.value=true
  name.value=error.value=''
  options.value=[]
  try {
    if (!id) {
      const list=await props.cards.listSnapshots()
      options.value=list.map(c=>({id:c.identityId,name:characterLabel(c,c.identityId)})).filter(c=>c.name)
      selected.value=options.value[0]?.id||''
      if (!selected.value) error.value='暂无可用角色'
    } else {
      const card=await props.cards.getSnapshot({identityId:id})
      name.value=characterLabel(card,id)
      if (!name.value) throw Error()
      emit('bind',id)
    }
  } catch { error.value='角色不可用，保留人物原名' }
  finally { busy.value=false }
}
if (props.bound) void load(props.bound)
</script>
<template>
  <div class="stack">
    <p v-if="name">本席角色 · {{ name }}</p>
    <p v-if="error" role="status">{{ error }}</p>
    <template v-if="bound">
      <button type="button" class="btn" :disabled="busy" @click="load(bound)">更新角色</button>
      <button type="button" class="btn" :disabled="busy" @click="name=error='';emit('bind','')">解绑角色</button>
    </template>
    <template v-else-if="options.length">
      <select aria-label="本席角色" v-model="selected"><option v-for="o in options" :key="o.id" :value="o.id">{{ o.name }}</option></select>
      <button type="button" class="btn" :disabled="busy" @click="load(selected)">绑定角色</button>
    </template>
    <button type="button" class="btn" v-else :disabled="busy" @click="load()">选择本席角色</button>
  </div>
</template>
