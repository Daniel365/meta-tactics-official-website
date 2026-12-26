import { cfgString } from '../../utils/config'
import { canonicalOrigin } from '../../utils/seo'

/** 公开站点元信息：canonical 域名与站长验证值（验证值本就要公开在页面 head）。 */
export default defineEventHandler((event) => {
  const val = (key: string) => { try { return cfgString(key) || '' } catch { return '' } }
  return {
    canonical_origin: canonicalOrigin(getRequestURL(event).origin), 
    baidu_site_verification: val('seo.baidu_site_verification'),
    google_site_verification: val('seo.google_site_verification'),
    bing_site_verification: val('seo.bing_site_verification'),
  }
})
