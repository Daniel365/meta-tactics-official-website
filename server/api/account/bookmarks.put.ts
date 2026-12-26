import { putBookmark } from '../../utils/account'
export default defineEventHandler(async (event) => putBookmark(event, await readBody(event)))
