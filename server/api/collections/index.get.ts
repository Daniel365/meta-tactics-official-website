import { listCollections, type Board } from '../../utils/content'

/** 公开合集墙：默认只返回 published，按 sort 排 */
export default defineEventHandler((event) => {
  const q = getQuery(event)
  const board = (q.board as Board) || undefined
  return listCollections(board)
})
