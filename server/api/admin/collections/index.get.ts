import { listAllCollections } from '../../../utils/content'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return listAllCollections()
})
