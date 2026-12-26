import { registerUser } from '../../utils/identity'
export default defineEventHandler(async (event) => ({ user: await registerUser(event, await readBody(event)) }))
