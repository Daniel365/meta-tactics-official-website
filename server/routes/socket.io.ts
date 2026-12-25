/**
 * Socket.IO 入口路由（同端口 3200，/socket.io）：polling 走 handler，websocket 走 Nitro
 * 实验性 websocket peer，两者都委托 server/utils/realtime.ts 的 engine。
 * 必须是扫描路由文件——plugin 里 router.use 的 handler 带不上 __websocket__，
 * 升级请求会被当普通 HTTP 落到 engine 并 400（2026-12-24 实测）。
 * 鉴权在 realtime 的 /admin namespace 中间件（official_admin_sid cookie），这里不放行任何东西。
 */
import { handleSocketIoRequest, handleSocketIoWebSocket } from '../utils/realtime'

export default defineEventHandler({
  handler(event) {
    handleSocketIoRequest(event)
  },
  websocket: {
    open(peer) {
      handleSocketIoWebSocket(peer)
    },
  },
})
