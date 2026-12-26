import { postCanonicalPath } from '../../../utils/seo'
import { enqueueContentChange } from '../../../utils/webmaster'
export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const db = useDb()
  const row = db.prepare(
    `SELECT p.*, c.slug AS collection_slug, c.access AS collection_access
     FROM posts p LEFT JOIN collections c ON c.id = p.collection_id WHERE p.id = ?`,
  ).get(id) as any
  const path = row && row.status === 'published' ? postCanonicalPath(row) : ''
  db.prepare('DELETE FROM posts WHERE id = ?').run(id)
  if (path) enqueueContentChange('post', id, 'deleted', path)
  return { ok: true }
})
