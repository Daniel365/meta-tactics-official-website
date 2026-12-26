import { loginWithEmailCode } from '../../../utils/identity'
export default defineEventHandler(async (event) => ({ user: loginWithEmailCode(event, await readBody(event)) }))
