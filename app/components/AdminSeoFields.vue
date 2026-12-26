<script setup lang="ts">
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'

/** 搜索与分享（SEO/GEO）：一排一行，留空走回落；字段全下划线，不展示字段名。 */
export type SeoFields = {
  seo_title: string
  seo_description: string
  social_image: string
  canonical_path: string
  indexable: boolean
}
const model = defineModel<SeoFields>({ required: true })
</script>

<template>
  <div class="seo-fields">
    <p class="seo-fields__head">搜索与分享</p>
    <div class="seo-fields__row">
      <Label>搜索标题</Label>
      <Input v-model="model.seo_title" maxlength="200" placeholder="留空用标题" />
    </div>
    <div class="seo-fields__row">
      <Label>搜索描述</Label>
      <Textarea v-model="model.seo_description" rows="3" maxlength="500" placeholder="留空用摘要，搜索引擎与 AI 引用时展示" />
    </div>
    <div class="seo-fields__row">
      <Label>分享图</Label>
      <div class="seo-fields__img">
        <Input v-model="model.social_image" maxlength="1000" placeholder="留空用封面，填图片地址" />
        <img v-if="model.social_image" :src="model.social_image" alt="" />
      </div>
    </div>
    <div class="seo-fields__row">
      <Label>规范地址</Label>
      <Input v-model="model.canonical_path" maxlength="300" placeholder="留空按地址自动生成，填写须以 / 开头" />
    </div>
    <div class="seo-fields__row seo-fields__row--switch">
      <Label>允许收录</Label>
      <div class="seo-fields__switch">
        <Switch v-model="model.indexable" />
        <span>{{ model.indexable ? '允许收录' : '不收录' }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.seo-fields{display:flex;flex-direction:column;gap:14px;font-size:14px}
.seo-fields__head{font-size:14px;font-weight:600;margin:0}
.seo-fields__row{display:flex;flex-direction:column;gap:6px}
.seo-fields__row label{font-size:12px;opacity:.75}
.seo-fields__row input,.seo-fields__row textarea{font-size:14px}
.seo-fields__img{display:flex;gap:10px;align-items:center}
.seo-fields__img input{flex:1}
.seo-fields__img img{width:64px;height:44px;object-fit:cover;border-radius:6px;flex:none}
.seo-fields__switch{display:flex;align-items:center;gap:10px}
</style>
