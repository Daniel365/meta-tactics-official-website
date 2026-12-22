export default defineEventHandler((event) => {
  requireAdmin(event)
  const db = useDb()
  return { snapshot: getAihot(db), skill: aihotSkillInstalled() }
})
