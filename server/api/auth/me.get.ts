import { resolveSubject } from '../../utils/identity'
export default defineEventHandler((event) => ({ subject: resolveSubject(event, true) }))
