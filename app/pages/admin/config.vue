<script setup lang="ts">
import { KeyRound, Loader2, RotateCcw, Save, Settings2, ShieldCheck, TriangleAlert } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })

type ConfigItem = {
  key: string; group: string; label: string; description: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'url' | 'path' | 'secret'
  options: { value: string; label: string }[] | null
  min: number | null; max: number | null; placeholder: string | null
  env_name: string | null; default_value: string | number | boolean
  value: string | number | boolean; configured: boolean; has_db_value: boolean
  source: 'db' | 'env' | 'default'; source_label: string
  env_error: string | null; decrypt_error: boolean; restart_required: boolean
  updated_at: string | null; updated_by: string | null
}
type Payload = {
  groups: { id: string; label: string; description: string; items: ConfigItem[] }[]
  bootstrap: { key: string; label: string; description: string; value: string; configured: boolean; restart_required: boolean }[]
  audit: { id: number; key: string; action: string; old_value: string; new_value: string; actor: string; created_at: string }[]
  encryption: { configured: boolean; sourceEnv: string | null }
}

const empty: Payload = { groups: [], bootstrap: [], audit: [], encryption: { configured: false, sourceEnv: null } }
const { data, status, error } = await useFetch<Payload>('/api/admin/config', { default: () => empty })

const drafts = reactive<Record<string, any>>({})
const saving = ref(false)
const resetting = ref('')

function initDrafts(payload: Payload) {
  for (const g of payload.groups) {
    for (const item of g.items) {
      // 敏感项只回显脱敏值，输入框留空 = 不改；其余项用当前生效值预填
      drafts[item.key] = item.type === 'secret' ? '' : item.value
    }
  }
}
initDrafts(data.value ?? empty)

const allItems = computed(() => (data.value?.groups ?? []).flatMap((g) => g.items))
function isDirty(item: ConfigItem): boolean {
  const draft = drafts[item.key]
  if (item.type === 'secret') return typeof draft === 'string' && draft.trim() !== ''
  if (item.type === 'number') return Number(draft) !== Number(item.value)
  return draft !== item.value
}
const dirtyItems = computed(() => allItems.value.filter(isDirty))

function applyPayload(payload: Payload) {
  data.value = payload
  initDrafts(payload)
}

async function save() {
  if (saving.value || !dirtyItems.value.length) return
  const values: Record<string, unknown> = {}
  for (const item of dirtyItems.value) {
    values[item.key] = item.type === 'number' ? Number(drafts[item.key]) : drafts[item.key]
  }
  saving.value = true
  try {
    const r = await $fetch<Payload & { changed: string[] }>('/api/admin/config', { method: 'PUT', body: { values } })
    applyPayload(r)
    toast.success(r.changed.length ? `已保存 ${r.changed.length} 项，热生效` : '没有变化', {
      description: r.changed.length ? r.changed.join(' / ') : '提交的值与当前生效值相同',
    })
  } catch (e) {
    toast.error('保存失败', { description: errText(e) })
  } finally {
    saving.value = false
  }
}

async function resetItem(item: ConfigItem) {
  if (resetting.value) return
  const ok = window.confirm(`恢复「${item.label}」？将删除后台保存的值，回到 ${item.env_name ? `env 回落（${item.env_name}）` : '默认值'}。`)
  if (!ok) return
  resetting.value = item.key
  try {
    const r = await $fetch<Payload & { changed: string[] }>('/api/admin/config', {
      method: 'PUT',
      body: { values: { [item.key]: null } },
    })
    applyPayload(r)
    toast.success(`「${item.label}」已恢复`, { description: '现在按 env 回落 / 默认值生效' })
  } catch (e) {
    toast.error('恢复失败', { description: errText(e) })
  } finally {
    resetting.value = ''
  }
}

/* 一级分类 → 二级分组（支付已独立到 /admin/payment，这里只留入口） */
const CATEGORIES = [
  { label: '站点与站长', groups: ['site', 'identity', 'analytics'] },
  { label: '内容与采集', groups: ['content'] },
  { label: '系统运行', groups: ['scheduler', '__bootstrap', '__audit'] },
  { label: '安全与通知', groups: ['auth', 'mail'] },
]
const selectedGroup = ref('content')
const visibleGroups = computed(() => (data.value?.groups ?? []).filter((g) => g.id !== 'payment'))
function groupLabel(id: string) {
  if (id === '__bootstrap') return '引导项（.env）'
  if (id === '__audit') return '变更审计'
  return visibleGroups.value.find((g) => g.id === id)?.label ?? id
}
const SOURCE_CLS: Record<string, string> = { db: 'is-db', env: 'is-env', default: 'is-default' }
useHead({ title: '后台 · 配置中心' })
</script>

<template>
  <div class="cfg">
    <header class="cfg-head">
      <div>
        <p class="cfg-label"><Settings2 class="inline size-3.5" /> CONFIG CENTER</p>
        <h1 class="cfg-title">配置中心</h1>
        <p class="cfg-lead">
          运行时配置都在这里维护，保存即热生效，不用改 env 文件、不用重启。
          读取顺序：后台配置（DB）&gt; env 回落 &gt; 默认值，每项都标了当前来源。
          端口、数据库路径等引导项见只读区；加密主密钥自动生成在本机，不用填 env。
        </p>
      </div>
      <div class="cfg-actions">
        <span v-if="dirtyItems.length" class="cfg-dirty">{{ dirtyItems.length }} 项未保存</span>
        <Button :disabled="saving || !dirtyItems.length" @click="save">
          <Loader2 v-if="saving" class="animate-spin" />
          <Save v-else />
          {{ saving ? '保存中…' : '保存并生效' }}
        </Button>
      </div>
    </header>

    <p v-if="status === 'pending'" class="cfg-note">加载中…</p>
    <p v-else-if="error" class="cfg-warn" role="alert">
      <TriangleAlert class="inline size-4" /> 配置加载失败：{{ errText(error) }}（未登录会先跳登录页）
    </p>

    <p v-if="data && !data.encryption.configured" class="cfg-warn" role="alert">
      <KeyRound class="inline size-4" />
      加密主密钥不可用：本机密钥文件无法读写，敏感项（API Key / Token）暂时不能保存到后台。
      请检查服务器 .data 目录权限后刷新；非敏感项不受影响。
    </p>
    <p v-else-if="data" class="cfg-ok">
      <ShieldCheck class="inline size-4" />
      敏感项加密已就绪（主密钥来源 {{ data.encryption.sourceEnv }}，只显示来源、永不回显值）。
    </p>


    <div class="cfg-layout">
      <nav class="cfg-nav" aria-label="配置分类">
        <template v-for="cat in CATEGORIES" :key="cat.label">
          <p class="cfg-nav__label">{{ cat.label }}</p>
          <button v-for="gid in cat.groups" :key="gid" type="button" class="cfg-nav__item" :class="{ 'is-active': selectedGroup === gid }" @click="selectedGroup = gid">{{ groupLabel(gid) }}</button>
        </template>
        <p class="cfg-nav__label">支付</p>
        <NuxtLink to="/admin/payment" class="cfg-nav__item">支付配置（独立页）→</NuxtLink>
      </nav>
      <div class="cfg-main">
    <section v-for="group in visibleGroups" v-show="selectedGroup === group.id" :key="group.id" class="cfg-card">
      <header class="cfg-card__head">
        <h2>{{ group.label }}</h2>
        <p>{{ group.description }}</p>
      </header>
      <div v-for="item in group.items" :key="item.key" class="cfg-row" :class="{ 'is-dirty': isDirty(item) }">
        <div class="cfg-row__meta">
          <Label :for="`cfg-${item.key}`" class="cfg-row__label">{{ item.label }}</Label>
          <p class="cfg-row__desc">{{ item.description }}</p>
          <p class="cfg-row__tags">
            <span class="cfg-tag" :class="SOURCE_CLS[item.source]">{{ item.source_label }}</span>
            <code>{{ item.key }}</code>
            <code v-if="item.env_name">env: {{ item.env_name }}</code>
            <span v-if="item.type !== 'secret'">默认：{{ String(item.default_value) }}</span>
            <span v-if="item.updated_at">上次修改 {{ item.updated_at }}<template v-if="item.updated_by"> · {{ item.updated_by }}</template></span>
          </p>
          <p v-if="item.env_error" class="cfg-row__err">env 回落值不合法，已忽略：{{ item.env_error }}</p>
          <p v-if="item.decrypt_error" class="cfg-row__err">已保存的敏感值无法解密（主密钥可能已更换），请重新填写后保存。</p>
        </div>
        <div class="cfg-row__control">
          <Switch
            v-if="item.type === 'boolean'"
            :id="`cfg-${item.key}`"
            :model-value="drafts[item.key] === true"
            :aria-label="item.label"
            @update:model-value="drafts[item.key] = $event"
          />
          <select v-else-if="item.type === 'enum'" :id="`cfg-${item.key}`" v-model="drafts[item.key]" class="cfg-select">
            <option v-for="o in item.options ?? []" :key="o.value" :value="o.value">{{ o.label }}（{{ o.value }}）</option>
          </select>
          <PasswordInput
            v-else-if="item.type === 'secret'"
            :id="`cfg-${item.key}`"
            v-model="drafts[item.key]"
            autocomplete="new-password"
            :placeholder="item.decrypt_error ? '已保存值无法解密，请重新填写' : item.configured ? `已配置 ${item.value}，留空不改` : '未配置，填写后加密保存'"
          />
          <Input
            v-else-if="item.type === 'number'"
            :id="`cfg-${item.key}`"
            v-model="drafts[item.key]"
            type="number"
            :min="item.min ?? undefined"
            :max="item.max ?? undefined"
          />
          <Input v-else :id="`cfg-${item.key}`" v-model="drafts[item.key]" :placeholder="item.placeholder ?? undefined" />
          <Button
            v-if="item.has_db_value"
            variant="ghost"
            size="sm"
            class="cfg-reset"
            :disabled="resetting === item.key"
            @click="resetItem(item)"
          >
            <Loader2 v-if="resetting === item.key" class="animate-spin" />
            <RotateCcw v-else />
            恢复 env / 默认
          </Button>
        </div>
      </div>
    </section>

    <section v-show="selectedGroup === '__bootstrap'" class="cfg-card">
      <header class="cfg-card__head">
        <h2>引导项（.env，只读）</h2>
        <p>端口、数据库、初始管理员应急口令等引导项只明示状态；加密主密钥自动生成在本机密钥文件，不用填 env，永不回显。</p>
      </header>
      <div v-for="b in data?.bootstrap ?? []" :key="b.key" class="cfg-row">
        <div class="cfg-row__meta">
          <p class="cfg-row__label">{{ b.label }}</p>
          <p class="cfg-row__desc">{{ b.description }}</p>
        </div>
        <div class="cfg-row__control cfg-row__control--ro">
          <span class="cfg-tag" :class="b.configured ? 'is-db' : 'is-default'">{{ b.configured ? '已配置' : '未配置 / 默认' }}</span>
          <code class="cfg-ro-value">{{ b.value }}</code>
        </div>
      </div>
    </section>

    <section v-show="selectedGroup === '__audit'" class="cfg-card">
      <header class="cfg-card__head">
        <h2>变更审计</h2>
        <p>最近 50 条配置变更，敏感项只记录脱敏值。</p>
      </header>
      <p v-if="!(data?.audit ?? []).length" class="cfg-note cfg-note--pad">还没有变更记录。</p>
      <ul v-else class="cfg-audit">
        <li v-for="a in data?.audit ?? []" :key="a.id">
          <code>{{ a.key }}</code>
          <span>{{ a.action === 'reset' ? '恢复' : '更新' }}</span>
          <span class="cfg-audit__vals">{{ a.old_value || '（空）' }} → {{ a.new_value || '（空）' }}</span>
          <span class="cfg-audit__meta">{{ a.actor }} · {{ a.created_at }}</span>
        </li>
      </ul>
    </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cfg-layout { display: grid; grid-template-columns: 200px minmax(0,1fr); gap: 20px; align-items: start; }
.cfg-nav { position: sticky; top: 84px; display: flex; flex-direction: column; gap: 2px; padding: 14px; border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); }
.cfg-nav__label { margin: 12px 8px 6px; font: 500 10px/1 var(--font-mono); letter-spacing: 2px; color: var(--adm-ink-dim4, #5c6572); }
.cfg-nav__label:first-child { margin-top: 0; }
.cfg-nav__item { display: block; padding: 8px; border: 0; border-radius: 8px; background: none; color: var(--adm-ink-muted, #a3adbb); font-size: 13.5px; text-align: left; text-decoration: none; cursor: pointer; }
.cfg-nav__item:hover { background: rgba(255,255,255,.04); }
.cfg-nav__item.is-active { background: rgba(255,77,46,.1); color: var(--adm-ink, #ebf0f5); }
.cfg-main { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
@media (max-width: 900px) { .cfg-layout { grid-template-columns: 1fr; } .cfg-nav { position: static; flex-direction: row; flex-wrap: wrap; align-items: center; } }
.cfg { display: flex; flex-direction: column; gap: 22px; font-size: 14px; line-height: 1.6; }
.cfg-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
.cfg-label { margin: 0 0 8px; font: 500 10px/1 var(--font-mono); letter-spacing: 2px; color: var(--adm-accent, #ff4d2e); text-transform: uppercase; }
.cfg-title { margin: 0; font: 600 28px/1.15 var(--font-display); letter-spacing: -.02em; color: var(--adm-ink, #ebf0f5); }
.cfg-lead { margin: 8px 0 0; max-width: 72ch; font-size: 13px; line-height: 1.65; color: var(--adm-ink-dim3, #67717f); }
.cfg-actions { display: flex; align-items: center; gap: 12px; }
.cfg-dirty { font-size: 12.5px; color: var(--adm-accent, #ff4d2e); }
.cfg-note { margin: 0; font-size: 13px; color: var(--adm-ink-dim3, #67717f); }
.cfg-note--pad { padding: 16px 20px; }
.cfg-warn { margin: 0; padding: 12px 16px; border-radius: 10px; font-size: 13px; line-height: 1.65; color: var(--adm-accent-soft-ink, #ff8a76); background: rgba(255, 90, 74, .08); border: 1px solid rgba(255, 90, 74, .22); }
.cfg-ok { margin: 0; padding: 12px 16px; border-radius: 10px; font-size: 13px; color: var(--adm-ink-muted, #a3adbb); background: var(--adm-surface, #0d1015); border: 1px solid var(--adm-line5, #232a35); }
.cfg-card { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); overflow: hidden; }
.cfg-card__head { padding: 18px 20px 6px; }
.cfg-card__head h2 { margin: 0; font: 600 17px/1.3 var(--font-display); color: var(--adm-ink, #ebf0f5); }
.cfg-card__head p { margin: 4px 0 0; font-size: 12.5px; color: var(--adm-ink-dim3, #67717f); }
.cfg-row { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 18px 28px; padding: 16px 20px; border-top: 1px solid var(--adm-line5, #232a35); align-items: start; }
.cfg-card__head + .cfg-row { border-top: none; margin-top: 8px; }
.cfg-row.is-dirty { background: rgba(255, 77, 46, .04); }
.cfg-row__label { font-size: 14px; font-weight: 550; color: var(--adm-ink, #ebf0f5); }
.cfg-row__desc { margin: 4px 0 0; font-size: 12.5px; line-height: 1.6; color: var(--adm-ink-dim3, #67717f); max-width: 68ch; }
.cfg-row__tags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 8px 0 0; font-size: 11.5px; color: var(--adm-ink-dim4, #5c6572); }
.cfg-row__tags code, .cfg-audit code, .cfg-ro-value { font-family: var(--font-mono); font-size: 11px; }
.cfg-row__err { margin: 6px 0 0; font-size: 12px; color: var(--adm-accent-soft-ink, #ff8a76); }
.cfg-row__control { display: flex; flex-direction: column; align-items: stretch; gap: 8px; min-width: 0; }
.cfg-row__control--ro { flex-direction: row; align-items: center; justify-content: flex-end; flex-wrap: wrap; }
.cfg-reset { align-self: flex-end; }
.cfg-select { height: 36px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--adm-line5, #232a35); background: var(--adm-bg, #0b0d11); color: var(--adm-ink, #ebf0f5); font-size: 13px; }
.cfg-audit { list-style: none; margin: 8px 0 0; padding: 0 20px 16px; display: flex; flex-direction: column; }
.cfg-audit li { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: baseline; padding: 9px 0; border-top: 1px solid var(--adm-line5, #232a35); font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.cfg-audit__vals { word-break: break-all; }
.cfg-audit__meta { margin-left: auto; font-size: 11.5px; color: var(--adm-ink-dim4, #5c6572); }
/* 来源标签：用原生 span 而不是 Badge（Badge 走 reka-ui Primitive，SSR 插槽结构对不上，会触发 hydration 告警） */
.cfg-tag {
  display: inline-flex; align-items: center; height: 20px; padding: 0 8px;
  border: 1px solid var(--adm-line5, #232a35); border-radius: 999px;
  font: 500 11px/1 var(--font-text); white-space: nowrap;
}
.is-db { color: var(--adm-ok, #4ade80); border-color: rgba(74, 222, 128, .35); }
.is-env { color: #f5c15c; border-color: rgba(245, 193, 92, .35); }
.is-default { color: var(--adm-ink-dim3, #67717f); }
@media (max-width: 900px) {
  .cfg-row { grid-template-columns: 1fr; }
  .cfg-row__control--ro { justify-content: flex-start; }
  .cfg-audit__meta { margin-left: 0; }
}
</style>
