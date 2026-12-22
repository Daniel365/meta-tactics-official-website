/**
 * 调度器启动器：Nitro 起来 3.5 秒后开始 30 秒一跳。
 *
 * globalThis 单例判断在 startScheduler() 里，dev 热重载不会起第二个 interval；
 * 任务定义由 server/utils/tasks.ts 在被导入时注册，这里显式 import 一次，
 * 免得没人引用它就一个任务都不注册。
 */
import { registerBuiltinTasks } from '../utils/tasks'

export default defineNitroPlugin(() => {
  registerBuiltinTasks()
  startScheduler()
})
