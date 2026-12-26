import { collectionCanonicalPath } from '../../../utils/seo'
import { enqueueContentChange } from '../../../utils/webmaster'
export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const db = useDb()
  const row = db.prepare('SELECT * FROM collections WHERE id = ?').get(id) as any
  const path = row && row.status === 'published' ? collectionCanonicalPath(row) : ''
  // 合集下的文章 collection_id / series_id 置空、系列随合集删除（外键已覆盖，这里再兜一层）
  db.prepare('UPDATE posts SET collection_id = NULL, series_id = NULL WHERE collection_id = ?').run(id)
  db.prepare('DELETE FROM series WHERE collection_id = ?').run(id)
  db.prepare('DELETE FROM collections WHERE id = ?').run(id)
  if (path) enqueueContentChange('collection', id, 'deleted', path)
  return { ok: true }
})
