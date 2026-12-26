import { loginUser } from '../../utils/identity'
export default defineEventHandler(async (event) => ({ user: loginUser(event, await readBody(event)) }))
