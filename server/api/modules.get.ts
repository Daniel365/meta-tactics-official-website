export default defineEventHandler(() =>
  useDb()
    .prepare("SELECT key, title, subtitle, href, status FROM modules WHERE status <> 'hidden' ORDER BY sort, id")
    .all(),
)
