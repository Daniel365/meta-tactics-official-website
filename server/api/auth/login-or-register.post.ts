import { loginOrRegisterUser } from '../../utils/identity'

/** 登录即注册：邮箱未注册自动建号，已注册验密码；成功合并访客数据。 */
export default defineEventHandler(async (event) => loginOrRegisterUser(event, await readBody(event)))
