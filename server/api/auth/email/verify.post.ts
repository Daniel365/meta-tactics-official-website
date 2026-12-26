import { verifyEmailToken } from '../../../utils/identity'
export default defineEventHandler(async (event) => verifyEmailToken(await readBody(event)))
