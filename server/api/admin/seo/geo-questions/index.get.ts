import { requireAdmin } from '../../../../utils/auth'
import { dueGeoQuestions, listGeoQuestions } from '../../../../utils/webmaster'
export default defineEventHandler((event) => {
  requireAdmin(event)
  return { questions: listGeoQuestions(), due_count: dueGeoQuestions().length }
})
