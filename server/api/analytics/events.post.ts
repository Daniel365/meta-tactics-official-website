import { recordAnalyticsEvents } from '../../utils/analytics'
export default defineEventHandler(async (event) => recordAnalyticsEvents(event, await readBody(event)))
