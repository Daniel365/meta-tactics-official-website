import { resetPassword } from '../../../utils/identity'
export default defineEventHandler(async (event) => resetPassword(await readBody(event)))
