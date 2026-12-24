/**
 * Socket.IO 挂载器：Nitro 启动时把实时层挂到同端口 3200 的 /socket.io/（namespace /admin）。
 * 连接即推一份调度快照（scheduler:task status=snapshot），任务页不用等下一次事件就能对齐；
 * 之后任务状态变化由调度器推 {taskId,status,at}，页面重拉接口对账。
 */
import { initRealtime } from '../utils/realtime'
import { getSchedulerSnapshot } from '../utils/scheduler'

export default defineNitroPlugin((nitroApp) => {
  initRealtime(nitroApp as any, {
    onAdminConnect: (socket) => {
      socket.emit('scheduler:task', {
        taskId: null,
        status: 'snapshot',
        at: new Date().toISOString(),
        snapshot: getSchedulerSnapshot(),
      })
    },
  })
})
