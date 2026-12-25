import { normalizePostList, postListTotal } from '~/utils/contentGroups'

/**
 * 章程 v5 P7：/tech 导航按内容显隐。
 * 无 tech 内容（或接口未落地/报错）时导航不出现，不许空白页上线；
 * 有内容才显示。同一 key 全站只发一次请求，SSR 就定好显隐，不闪烁。
 * limit=1 只是探活，后端若忽略该参数也不影响判定。
 */
export function useHasTechContent() {
  const { data } = useFetch<any>('/api/posts', {
    key: 'tech-nav-probe',
    query: { board: 'tech', limit: 1 },
    default: () => null,
  })
  const hasTech = computed(() => {
    if (!data.value) return false
    return postListTotal(data.value) > 0 || normalizePostList(data.value).length > 0
  })
  return { hasTech }
}
