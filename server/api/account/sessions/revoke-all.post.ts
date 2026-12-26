import { revokeAllSessions } from '../../../utils/account'
export default defineEventHandler((event) => revokeAllSessions(event))
