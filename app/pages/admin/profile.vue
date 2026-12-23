<script setup lang="ts">
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Loader2,
  Plus,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'vue-sonner'
import type { Profile, Social } from '~/composables/useWiki'

definePageMeta({ layout: 'admin', middleware: 'admin' })

const { data: remote, refresh } = await useFetch<Profile>('/api/admin/profile')
const toastApi = useToast()

/* 可编辑副本：直接绑表单，保存成功后再以服务端返回为准 */
const form = ref<Profile>(JSON.parse(JSON.stringify(remote.value ?? {})))
let syncing = true
watch(remote, (v) => {
  if (!v) return
  syncing = true
  form.value = JSON.parse(JSON.stringify(v))
  nextTick(() => (syncing = false))
})

const tab = ref('identity')
const saving = ref(false)
const dirty = ref(false)
watch(form, () => {
  if (!syncing) dirty.value = true
}, { deep: true })
onMounted(() => nextTick(() => (syncing = false)))

const roles = computed({
  get: () => form.value.roles ?? [],
  set: (v) => (form.value.roles = v),
})
const typing = computed(() => form.value.typing ?? [])
const stats = computed({
  get: () => form.value.stats ?? [],
  set: (v) => (form.value.stats = v),
})
const socials = computed({
  get: () => form.value.contact?.socials ?? [],
  set: (v) => {
    if (form.value.contact) form.value.contact.socials = v
  },
})
const extra = computed(() => form.value.contact?.extra ?? [])

/** 保存前把中文名之类的空值兜住，避免把 undefined 提交成非法 body */
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const body: any = { ...form.value }
    body.roles = (form.value.roles ?? []).filter((r) => r.label?.trim())
    body.typing = (form.value.typing ?? []).map((s) => s.trim()).filter(Boolean)
    body.slogans = (form.value.slogans ?? []).map((s) => s.trim()).filter(Boolean)
    body.stats = (form.value.stats ?? []).filter((s) => s.value?.trim() || s.caption?.trim())
    body.contact = {
      ...(form.value.contact ?? {}),
      socials: (form.value.contact?.socials ?? []).filter((s) => s.label?.trim() || s.value?.trim()),
      extra: (form.value.contact?.extra ?? []).map((s) => s.trim()).filter(Boolean),
    }
    const saved = await $fetch<Profile>('/api/admin/profile', { method: 'PUT', body })
    syncing = true
    form.value = JSON.parse(JSON.stringify(saved))
    dirty.value = false
    await refresh()
    nextTick(() => (syncing = false))
    toast.success('已保存，首页立即生效')
  } catch (e: any) {
    if (e?.statusCode === 401 || e?.data?.statusCode === 401) return navigateTo('/admin')
    toast.error('保存失败', { description: errText(e) })
  } finally {
    saving.value = false
  }
}

/* ---------- roles ---------- */
function addRole() {
  roles.value = [...roles.value, { key: String(roles.value.length + 1).padStart(2, '0'), label: '' }]
}
function removeRole(i: number) {
  roles.value = roles.value.filter((_, idx) => idx !== i)
}

/* ---------- typing ---------- */
const typingDraft = ref('')
function addTyping() {
  const v = typingDraft.value.trim()
  if (!v || typing.value.includes(v)) return
  form.value.typing = [...typing.value, v]
  typingDraft.value = ''
}
function removeTyping(i: number) {
  form.value.typing = typing.value.filter((_, idx) => idx !== i)
}

/* ---------- slogans ---------- */
const slogans = computed(() => form.value.slogans ?? [])
const sloganDraft = ref('')
function addSlogan() {
  const v = sloganDraft.value.trim()
  if (!v || slogans.value.includes(v)) return
  form.value.slogans = [...slogans.value, v]
  sloganDraft.value = ''
}
function removeSlogan(i: number) {
  form.value.slogans = slogans.value.filter((_, idx) => idx !== i)
}
function moveSlogan(i: number, dir: -1 | 1) {
  const arr = [...slogans.value]
  const j = i + dir
  if (j < 0 || j >= arr.length) return
  ;[arr[i], arr[j]] = [arr[j], arr[i]]
  form.value.slogans = arr
}
function addSloganPreset(v: string) {
  if (slogans.value.includes(v) || slogans.value.length >= 12) return
  form.value.slogans = [...slogans.value, v]
}
/** 灵感库：改文案时直接点一下就能加进去，再手动微调 */
const SLOGAN_PRESETS = [
  '有趣的人，有料的交流',
  '靠谱的合作，长期的生意',
  '先做人，再做事，最后做品牌',
  '把过程公开，结果自然会来',
  '说得少，做得实；交了货才算数',
  '同路人，才走得远',
  '讲人话，讲真话，讲能落地的话',
  '不赚快钱，赚能重复的钱',
  '一个把技术、流量、生意连起来的人',
  '有事找我，没事也来坐坐',
]

/* ---------- socials ---------- */
function addSocial() {
  socials.value = [...socials.value, { key: '', label: '', value: '' }]
}
function removeSocial(i: number) {
  socials.value = socials.value.filter((_, idx) => idx !== i)
}
const SOCIAL_PRESETS: { key: string; label: string }[] = [
  { key: 'xiaohongshu', label: '小红书' },
  { key: 'douyin', label: '抖音' },
  { key: 'bilibili', label: '哔哩哔哩' },
  { key: 'github', label: 'GitHub' },
  { key: 'x', label: 'X / Twitter' },
  { key: 'wechat', label: '微信' },
]
function applyPreset(s: Social, preset: { key: string; label: string }) {
  s.key = preset.key
  s.label = preset.label
}

/* ---------- stats ---------- */
function addStat() {
  stats.value = [...stats.value, { value: '', caption: '' }]
}
function removeStat(i: number) {
  stats.value = stats.value.filter((_, idx) => idx !== i)
}

/* ---------- extra ---------- */
const extraDraft = ref('')
function addExtra() {
  const v = extraDraft.value.trim()
  if (!v) return
  if (form.value.contact) form.value.contact.extra = [...extra.value, v]
  extraDraft.value = ''
}
function removeExtra(i: number) {
  if (form.value.contact) form.value.contact.extra = extra.value.filter((_, idx) => idx !== i)
}

/* ---------- 未保存提醒 ---------- */
function beforeUnload(e: BeforeUnloadEvent) {
  if (!dirty.value) return
  e.preventDefault()
  e.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

useHead({ title: '后台 · 个人名片' })
</script>

<template>
  <div v-if="form && form.contact" class="pf">
    <header class="pf-head">
      <div class="pf-head__main">
        <p class="pf-head__label">PROFILE / 个人名片</p>
        <h1 class="pf-head__title">首页名片</h1>
        <p class="pf-head__lead">首页只靠这张名片撑住。下面每一格都直接决定首页长什么样。</p>
      </div>
      <div class="pf-head__actions">
        <Badge v-if="dirty" variant="outline" class="pf-dirty">未保存</Badge>
        <Button variant="outline" size="sm" as="a" href="/" target="_blank">
          <ExternalLink />
          预览
        </Button>
        <Button size="sm" :disabled="saving" @click="save">
          <Loader2 v-if="saving" class="animate-spin" />
          <Save v-else />
          {{ saving ? '保存中…' : '保存' }}
        </Button>
      </div>
    </header>

    <div class="pf-grid">
      <!-- 表单 -->
      <section class="pf-form">
        <Tabs v-model="tab">
          <TabsList class="pf-tabs">
            <TabsTrigger value="identity">身份</TabsTrigger>
            <TabsTrigger value="card">名片</TabsTrigger>
            <TabsTrigger value="stats">数字</TabsTrigger>
          </TabsList>

          <!-- 身份 -->
          <TabsContent value="identity" class="pf-pane">
            <div class="pf-section">
              <h2 class="pf-section__title">基础信息</h2>
              <div class="pf-row pf-row--3">
                <div class="pf-field">
                  <Label>Logo</Label>
                <Input v-model="form.logo" maxlength="8" placeholder="MY" />
                </div>
                <div class="pf-field pf-field--wide">
                  <Label>顶部标签</Label>
                <Input v-model="form.label" maxlength="60" placeholder="META TACTICS / 元弈" />
                </div>
              </div>
            <div class="pf-row pf-row--2">
              <div class="pf-field">
                <Label>品牌中文名</Label>
                <Input v-model="form.brandCjk" maxlength="16" placeholder="元弈" />
              </div>
              <div class="pf-field">
                <Label>品牌英文名</Label>
                <Input v-model="form.brandEn" maxlength="32" placeholder="META TACTICS" />
              </div>
            </div>
              <div class="pf-row pf-row--2">
                <div class="pf-field">
                <Label>署名（大字）</Label>
                <Input v-model="form.nameEn" maxlength="30" placeholder="DANIEL" />
                </div>
                <div class="pf-field">
                <Label>中文名（可留空）</Label>
                <Input v-model="form.nameCjk" maxlength="20" placeholder="留空则只显示英文署名" />
                </div>
              </div>
              <div class="pf-row pf-row--2">
                <div class="pf-field">
                  <Label>所在城市</Label>
                  <Input v-model="form.location" maxlength="30" placeholder="广东 深圳" />
                </div>
                <div class="pf-field">
                  <Label>头像地址</Label>
                  <Input v-model="form.avatar" maxlength="300" placeholder="/img/avatar.jpg" />
                  <p class="pf-hint">站内路径或 https 外链</p>
                </div>
              </div>
            </div>

            <Separator />

            <div class="pf-section">
              <h2 class="pf-section__title">主张</h2>
              <div class="pf-field">
                <Label>一句话主张 <span class="pf-hint-inline">换行 = 两行</span></Label>
                <Textarea v-model="form.tagline" rows="3" maxlength="160" placeholder="把技术、流量与商业闭环跑通，&#10;再把过程公开给你看。" />
              </div>
            </div>

            <Separator />

            <div class="pf-section">
              <div class="pf-section__head">
                <h2 class="pf-section__title">标语轮播</h2>
                <span class="pf-hint-inline">{{ slogans.length }} / 12</span>
              </div>
              <p class="pf-hint">名片上每 4.2 秒换一句，按这里从上到下的顺序轮播。建议 3–6 句，每句 ≤ 30 字。</p>
              <div class="pf-slogan-list">
                <div v-for="(t, i) in slogans" :key="i" class="pf-inline-row">
                  <span class="pf-slogan-no" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
                  <Input v-model="slogans[i]" maxlength="30" :placeholder="`第 ${i + 1} 句`" />
                  <Button variant="ghost" size="icon-sm" type="button" aria-label="上移" :disabled="i === 0" @click="moveSlogan(i, -1)">
                    <ArrowUp class="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" type="button" aria-label="下移" :disabled="i === slogans.length - 1" @click="moveSlogan(i, 1)">
                    <ArrowDown class="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" type="button" aria-label="删除" @click="removeSlogan(i)">
                    <Trash2 class="size-3.5" />
                  </Button>
                </div>
                <p v-if="!slogans.length" class="pf-hint">还没加。下面是几句可以直接用的。</p>
              </div>
              <div class="pf-inline-row">
                <Input v-model="sloganDraft" maxlength="30" placeholder="输入新的一句，Enter 添加" @keydown.enter.prevent="addSlogan" />
                <Button variant="outline" size="sm" :disabled="slogans.length >= 12" @click="addSlogan"><Plus />添加</Button>
              </div>
              <div class="pf-presets" aria-label="标语灵感">
                <button
                  v-for="p in SLOGAN_PRESETS"
                  :key="p"
                  type="button"
                  class="pf-preset"
                  :disabled="slogans.includes(p) || slogans.length >= 12"
                  @click="addSloganPreset(p)"
                >
                  + {{ p }}
                </button>
              </div>
            </div>

            <Separator />

            <div class="pf-section">
              <div class="pf-section__head">
                <h2 class="pf-section__title">身份标签</h2>
                <Button variant="outline" size="xs" @click="addRole"><Plus />添加</Button>
              </div>
              <p class="pf-hint">首页用 × 串联显示。key 用于内部排序，可留空。</p>
              <div v-for="(r, i) in roles" :key="i" class="pf-inline-row">
                <Input v-model="r.key" class="pf-inline-row__key" maxlength="16" placeholder="01" />
                <Input v-model="r.label" maxlength="16" placeholder="全栈工程师" />
                <Button variant="ghost" size="icon-sm" type="button" aria-label="删除" @click="removeRole(i)">
                  <Trash2 />
                </Button>
              </div>
            </div>

            <Separator />

            <div class="pf-section">
              <h2 class="pf-section__title">打字机轮播</h2>
              <p class="pf-hint">首页 <code>$ whoami →</code> 那行循环打字。</p>
              <div class="pf-chips">
                <span v-for="(t, i) in typing" :key="t" class="pf-chip">
                  {{ t }}
                  <button type="button" aria-label="移除" @click="removeTyping(i)">
                    <Trash2 class="size-3" />
                  </button>
                </span>
                <span v-if="!typing.length" class="pf-hint">还没加。</span>
              </div>
              <div class="pf-inline-row">
                <Input v-model="typingDraft" maxlength="24" placeholder="输入后按 Enter" @keydown.enter.prevent="addTyping" />
                <Button variant="outline" size="sm" @click="addTyping"><Plus />添加</Button>
              </div>
            </div>
          </TabsContent>

          <!-- 名片 -->
          <TabsContent value="card" class="pf-pane">
            <div class="pf-section">
              <h2 class="pf-section__title">微信</h2>
              <div class="pf-row pf-row--2">
                <div class="pf-field">
                  <Label>微信号</Label>
                  <Input v-model="form.contact.wechat" maxlength="40" placeholder="zq872464" />
                </div>
                <div class="pf-field">
                  <Label>微信旁提示</Label>
                  <Input v-model="form.contact.wechatNote" maxlength="30" placeholder="加我微信" />
                </div>
              </div>
              <div class="pf-row pf-row--2">
                <div class="pf-field">
                  <Label>二维码图片</Label>
                  <Input v-model="form.contact.qr" maxlength="300" placeholder="/img/wechat-qr.jpg" />
                  <p class="pf-hint">把二维码图放到 <code>public/img/</code>，这里填 <code>/img/xxx.jpg</code></p>
                </div>
                <div class="pf-field">
                  <Label>邮箱</Label>
                  <Input v-model="form.contact.email" type="email" maxlength="80" placeholder="hi@example.com" />
                </div>
              </div>
            </div>

            <Separator />

            <div class="pf-section">
              <div class="pf-section__head">
                <h2 class="pf-section__title">社交账号</h2>
                <Button variant="outline" size="xs" @click="addSocial"><Plus />添加</Button>
              </div>
              <p class="pf-hint">小红书 / 抖音等。显示在名片上，旁边有「复制」按钮。微信在上一栏单独填，这里不用再加。</p>
              <div v-for="(s, i) in socials" v-show="s.label !== '微信' && s.key !== 'wechat'" :key="i" class="pf-social">
                <div class="pf-social__row">
                  <Input v-model="s.label" class="pf-inline-row__key" maxlength="20" placeholder="小红书" />
                  <Input v-model="s.value" maxlength="60" placeholder="aigc1680" />
                  <Button variant="ghost" size="icon-sm" type="button" aria-label="删除" @click="removeSocial(i)">
                    <Trash2 />
                  </Button>
                </div>
                <div class="pf-social__presets">
                  <button
                    v-for="p in SOCIAL_PRESETS"
                    :key="p.key"
                    type="button"
                    class="pf-preset"
                    :class="{ 'is-on': s.label === p.label }"
                    @click="applyPreset(s, p)"
                  >
                    {{ p.label }}
                  </button>
                </div>
              </div>
            </div>

            <Separator />

            <div class="pf-section">
              <h2 class="pf-section__title">其他链接</h2>
              <div class="pf-chips">
                <span v-for="(e, i) in extra" :key="i" class="pf-chip">
                  {{ e }}
                  <button type="button" aria-label="移除" @click="removeExtra(i)">
                    <Trash2 class="size-3" />
                  </button>
                </span>
                <span v-if="!extra.length" class="pf-hint">例如「公众号：xxx」。</span>
              </div>
              <div class="pf-inline-row">
                <Input v-model="extraDraft" maxlength="80" placeholder="公众号：xxx" @keydown.enter.prevent="addExtra" />
                <Button variant="outline" size="sm" @click="addExtra"><Plus />添加</Button>
              </div>
            </div>
          </TabsContent>

          <!-- 数字 -->
          <TabsContent value="stats" class="pf-pane">
            <div class="pf-section">
              <div class="pf-section__head">
                <h2 class="pf-section__title">数字（可选）</h2>
                <Button variant="outline" size="xs" @click="addStat"><Plus />添加</Button>
              </div>
              <p class="pf-hint">留空 = 首页整块隐藏。不想要「吹牛数据」就清空。</p>
              <div v-for="(s, i) in stats" :key="i" class="pf-inline-row">
                <Input v-model="s.value" class="pf-inline-row__key" maxlength="12" placeholder="128" />
                <Input v-model="s.caption" maxlength="24" placeholder="篇文章" />
                <Button variant="ghost" size="icon-sm" type="button" aria-label="删除" @click="removeStat(i)">
                  <Trash2 />
                </Button>
              </div>
              <div v-if="!stats.length" class="pf-empty">
                <Sparkles class="size-4" />
                <span>目前留空，首页不显示数字块。</span>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </section>

      <!-- 预览 -->
      <aside class="pf-preview">
        <div class="pf-preview__head">
          <p class="pf-head__label">LIVE PREVIEW</p>
          <button type="button" class="pf-preview__reload" @click="refresh().then(() => toastApi.info('已刷新服务端数据'))">
            <RotateCw class="size-3.5" />
            重新拉取
          </button>
        </div>
        <div class="pf-card">
          <div class="pf-card__top">
            <span class="pf-card__logo">{{ form.logo }}</span>
            <span class="pf-card__label">{{ form.label }}</span>
          </div>

          <div class="pf-card__id">
            <span class="pf-card__avatar">
              <img v-if="form.avatar" :src="form.avatar" alt="" />
              <span v-else>{{ (form.brandCjk || form.nameCjk || '元').slice(0, 1) }}</span>
            </span>
            <div class="pf-card__name">
              <strong>{{ form.brandCjk || '元弈' }}</strong>
              <small>{{ form.brandEn || 'META TACTICS' }}</small>
              <em v-if="form.location" class="pf-card__loc">{{ form.location }}</em>
            </div>
          </div>

          <div class="pf-card__en">
            <p>HELLO, WORLD. I'M</p>
            <strong>{{ form.nameEn || 'ENGLISH NAME' }}</strong>
          </div>

          <div class="pf-card__roles">
            <template v-for="(r, i) in roles.filter((x) => x.label)" :key="i">
              <span v-if="i" class="pf-card__sep">×</span>
              <span>{{ r.label }}</span>
            </template>
            <span v-if="!roles.filter((x) => x.label).length" class="pf-hint">— 身份标签</span>
          </div>

          <p class="pf-card__tagline">{{ form.tagline || '一句话主张' }}</p>

          <div class="pf-card__rows">
            <div v-if="form.contact.wechat" class="pf-card__row">
              <span>微信</span>
              <code>{{ form.contact.wechat }}</code>
            </div>
            <div
              v-for="s in socials.filter((x) => x.value && x.key !== 'wechat' && x.label !== '微信')"
              :key="s.key + s.label"
              class="pf-card__row"
            >
              <span>{{ s.label }}</span>
              <code>{{ s.value }}</code>
            </div>
            <div v-if="form.contact.email" class="pf-card__row">
              <span>邮箱</span>
              <code>{{ form.contact.email }}</code>
            </div>
          </div>

          <div v-if="form.contact.qr" class="pf-card__qr">
            <img :src="form.contact.qr" alt="微信二维码" />
            <span>{{ form.contact.wechatNote || '扫二维码添加我为朋友' }}</span>
          </div>
        </div>
        <p class="pf-preview__note">这是简化预览。完整效果请点右上「预览」。</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.pf-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  flex-wrap: wrap;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--adm-line4, #1e252f);
}
.pf-head__label {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--adm-accent, #ff4d2e);
}
.pf-head__title {
  margin: 8px 0 0;
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--adm-ink, #ebf0f5);
}
.pf-head__lead {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}
.pf-head__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pf-dirty {
  color: var(--adm-accent-soft-ink2, #ffb3a4) !important;
  border-color: rgba(255, 77, 46, 0.35) !important;
  background: rgba(255, 77, 46, 0.08);
}

.pf-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 28px;
  margin-top: 26px;
  align-items: start;
}

.pf-form {
  min-width: 0;
}
.pf-tabs {
  width: 100%;
}
.pf-pane {
  display: flex;
  flex-direction: column;
  gap: 26px;
  margin-top: 10px;
}
.pf-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.pf-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.pf-section__title {
  font-family: var(--font-display);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--adm-ink, #ebf0f5);
}
.pf-row {
  display: grid;
  gap: 14px;
}
.pf-row--2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.pf-row--3 {
  grid-template-columns: 120px minmax(0, 1fr);
}
.pf-field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.pf-field :deep(label) {
  font-size: 12px;
  font-weight: 500;
  color: var(--adm-ink-muted, #a3adbb);
}
.pf-field :deep(input),
.pf-field :deep(textarea) {
  background: var(--adm-surface, #0d1015);
}
.pf-hint {
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--adm-ink-dim3, #67717f);
}
.pf-hint code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-muted, #a3adbb);
}
.pf-hint-inline {
  margin-left: 6px;
  font-weight: 400;
  color: var(--adm-ink-dim3, #67717f);
}
.pf-inline-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pf-inline-row__key {
  max-width: 92px;
  flex: none;
}
.pf-inline-row :deep(input) {
  background: var(--adm-surface, #0d1015);
}
.pf-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.pf-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 6px 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--adm-line5, #232a35);
  background: var(--adm-popover, #12171e);
  font-size: 12.5px;
  color: var(--adm-ink, #ebf0f5);
}
.pf-chip button {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  color: var(--adm-ink-dim3, #67717f);
}
.pf-chip button:hover {
  background: rgba(255, 90, 74, 0.12);
  color: var(--adm-accent-soft-ink, #ff8a76);
}
.pf-social {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
}
.pf-social__presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-left: 2px;
}
.pf-preset {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--adm-line5, #232a35);
  font-size: 11px;
  color: var(--adm-ink-muted2, #8e99a8);
  transition: all 0.14s ease;
}
.pf-preset:hover {
  color: var(--adm-ink, #ebf0f5);
  border-color: var(--adm-ink-dim8, #35404f);
}
.pf-preset.is-on {
  color: var(--adm-accent-soft-ink, #ff8a76);
  border-color: rgba(255, 77, 46, 0.4);
  background: rgba(255, 77, 46, 0.08);
}
.pf-slogan-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
.pf-slogan-no { flex: none; width: 22px; font: 500 10px/1 var(--font-mono); color: var(--adm-ink-dim3, #67717f); }
.pf-presets { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.pf-presets .pf-preset:disabled { opacity: .4; cursor: default; }
.pf-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px;
  border-radius: 10px;
  border: 1px dashed var(--adm-line5, #232a35);
  font-size: 12.5px;
  color: var(--adm-ink-dim3, #67717f);
}

/* ---------- 预览 ---------- */
.pf-preview {
  position: sticky;
  top: 86px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.pf-preview__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.pf-preview__reload {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--adm-ink-dim3, #67717f);
}
.pf-preview__reload:hover {
  color: var(--adm-ink, #ebf0f5);
}
.pf-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 18px;
  border-radius: 16px;
  border: 1px solid var(--adm-line5, #232a35);
  background:
    radial-gradient(90% 60% at 100% 0%, rgba(255, 77, 46, 0.08), transparent 60%),
    var(--adm-surface2, #0f1319);
  overflow: hidden;
}
.pf-card__top {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--adm-line3, #1c232d);
}
.pf-card__logo {
  font-family: var(--font-display);
  font-weight: 700;
  font-size: 16px;
  color: var(--adm-accent, #ff4d2e);
}
.pf-card__label {
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.14em;
  color: var(--adm-ink-dim3, #67717f);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.pf-card__id {
  display: flex;
  align-items: center;
  gap: 10px;
}
.pf-card__avatar {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex: none;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--adm-input, #2a3340);
  background: var(--adm-mutedbg, #161c24);
  color: var(--adm-ink, #ebf0f5);
  font-size: 15px;
}
.pf-card__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pf-card__name {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.pf-card__name strong {
  font-size: 15px;
  font-weight: 600;
  color: var(--adm-ink, #fff);
}
.pf-card__name small {
  font-size: 11px;
  color: var(--adm-ink-dim3, #67717f);
}
.pf-card__loc {
  margin-top: 2px;
  font-size: 10.5px;
  font-style: normal;
  color: var(--adm-ink-dim4, #4d5765);
}
.pf-card__en p {
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.18em;
  color: var(--adm-ink-dim3, #67717f);
}
.pf-card__en strong {
  display: block;
  margin-top: 4px;
  font-family: var(--font-display);
  font-size: 34px;
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1;
  color: var(--adm-ink, #ebf0f5);
}
.pf-card__roles {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--adm-ink-muted, #a3adbb);
}
.pf-card__sep {
  color: var(--adm-accent, #ff4d2e);
  font-size: 10px;
}
.pf-card__tagline {
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--adm-ink2, #c8d0da);
  white-space: pre-line;
}
.pf-card__rows {
  display: flex;
  flex-direction: column;
  gap: 1px;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--adm-line3, #1c232d);
}
.pf-card__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 11px;
  background: var(--adm-surface, #0d1015);
  font-size: 11.5px;
}
.pf-card__row span {
  flex: none;
  color: var(--adm-ink-dim3, #67717f);
}
.pf-card__row code {
  flex: 1 1 0;
  text-align: right;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink, #ebf0f5);
}
.pf-card__qr {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-top: 4px;
  border-top: 1px solid var(--adm-line3, #1c232d);
}
.pf-card__qr img {
  width: 76px;
  height: 76px;
  border-radius: 8px;
  object-fit: cover;
  border: 1px solid var(--adm-line5, #232a35);
  background: #fff;
}
.pf-card__qr span {
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--adm-ink-muted2, #8e99a8);
}
.pf-preview__note {
  font-size: 11px;
  color: var(--adm-ink-dim5, #4f5866);
}

@media (max-width: 1180px) {
  .pf-grid {
    grid-template-columns: 1fr;
  }
  .pf-preview {
    position: static;
  }
}
@media (max-width: 640px) {
  .pf-row--2,
  .pf-row--3 {
    grid-template-columns: 1fr;
  }
  .pf-head__title {
    font-size: 24px;
  }
}
</style>
