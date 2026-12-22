export default defineEventHandler(() =>
  listBooks().filter((b: { published: number }) => b.published === 1),
)
