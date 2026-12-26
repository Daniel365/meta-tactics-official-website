import { sendAuthToken } from '../../../utils/identity'
export default defineEventHandler(async (event) => { const b = await readBody(event); return sendAuthToken(event, b?.email, 'login_code') })
