import { listCategories } from '../../../utils/content'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return listCategories()
})
