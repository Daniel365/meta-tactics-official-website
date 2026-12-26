import { putReadingProgress } from '../../utils/account'
export default defineEventHandler(async (event) => putReadingProgress(event, await readBody(event)))
